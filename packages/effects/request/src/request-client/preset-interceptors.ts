import type { RequestClient } from './request-client';
import type {
  MakeErrorMessageFn,
  RequestInterceptorConfig,
  ResponseInterceptorConfig,
} from './types';

import { $t } from '@vben/locales';
import { isFunction } from '@vben/utils';

import axios from 'axios';

import { isJwtExpiring } from './token-expiry';

/** 提前刷新后，再次对当前 token 提前刷新的最小间隔（毫秒） */
const REFRESH_RETRY_COOLDOWN = 10_000;

/**
 * Rejects a request that was never sent because the refresh it waited for failed.
 * Axios passes request interceptor rejections to the response interceptors, so
 * a 401 of the refresh call must not be mistaken for a 401 of this request.
 */
class TokenRefreshError extends Error {
  public readonly response?: unknown;

  constructor(cause: any) {
    super(cause?.message ?? 'Token refresh failed', { cause });
    this.name = 'TokenRefreshError';
    this.response = cause?.response;
  }
}

/** Tells queued 401 requests to run the regular refresh and re-authentication. */
class EarlyRefreshError extends Error {
  constructor(cause: unknown) {
    super('Early token refresh failed', { cause });
    this.name = 'EarlyRefreshError';
  }
}

export const defaultResponseInterceptor = ({
  // 已发布包的运行时契约：JS 消费方可能省略任一参数，省略时按上游
  // 语义回落到 code/data/0，参数类型因此标可选（默认值类型合法）。
  codeField = 'code',
  dataField = 'data',
  successCode = 0,
}: {
  /** 响应数据中代表访问结果的字段名 */
  codeField?: string;
  /** 响应数据中装载实际数据的字段名，或者提供一个函数从响应数据中解析需要返回的数据 */
  dataField?: ((response: any) => any) | string;
  /** 当codeField所指定的字段值与successCode相同时，代表接口访问成功。如果提供一个函数，则返回true代表接口访问成功 */
  successCode?: ((code: any) => boolean) | number | string;
}): ResponseInterceptorConfig => {
  return {
    fulfilled: (response) => {
      const { config, data: responseData, status } = response;

      if (config.responseReturn === 'raw') {
        return response;
      }

      if (status >= 200 && status < 400) {
        if (config.responseReturn === 'body') {
          return responseData;
        } else if (
          isFunction(successCode)
            ? successCode(responseData[codeField])
            : responseData[codeField] === successCode
        ) {
          return isFunction(dataField)
            ? dataField(responseData)
            : responseData[dataField];
        }
      }
      throw Object.assign({}, response, { response });
    },
  };
};

/**
 * 请求发送前检查 token，即将过期时先刷新再发送请求。
 * 检查或刷新失败时使用当前 token 继续请求，由 authenticateResponseInterceptor 处理后续的 401。
 */
export const authenticateRequestInterceptor = ({
  client,
  doRefreshToken,
  enableRefreshToken,
  formatToken,
  getToken,
  shouldRefreshToken = isJwtExpiring,
}: {
  client: RequestClient;
  /**
   * 刷新 token，内部不能使用注册了该拦截器的 client，否则刷新请求会等待自身完成。
   * 如果刷新期间已登出，应抛出 CanceledError，等待中的请求会被取消，不再发送。
   */
  doRefreshToken: () => Promise<string>;
  enableRefreshToken: boolean;
  formatToken: (token: string) => null | string;
  /** 获取当前 token */
  getToken: () => null | string;
  /** 判断是否需要提前刷新，默认在 JWT 过期前 60 秒内刷新 */
  shouldRefreshToken?: (token: string) => boolean | Promise<boolean>;
}): RequestInterceptorConfig => {
  let pendingRefresh: null | Promise<null | string> = null;
  let cooldownToken: null | string = null;
  let cooldownUntil = 0;

  async function isExpiring(token: string) {
    try {
      return await shouldRefreshToken(token);
    } catch (error) {
      console.warn('Failed to check the access token.', error);
      return false;
    }
  }

  async function refresh(token: string) {
    let newToken: null | string = null;
    let refreshError: unknown;
    client.isRefreshing = true;
    try {
      // Wrapped, so that a synchronous throw cannot settle this function
      // before the caller has assigned `pendingRefresh`.
      newToken = (await (async () => doRefreshToken())()) || null;
    } catch (error) {
      refreshError = error;
    }
    const isCanceled = axios.isCancel(refreshError);
    if (!newToken && !isCanceled) {
      console.warn('Early token refresh failed.', refreshError);
    }
    // A new token may count as expiring too (short lifetime, client clock ahead)
    cooldownToken = newToken ?? token;
    cooldownUntil = Date.now() + REFRESH_RETRY_COOLDOWN;

    // Reset first: after a failure, a queued 401 starts a regular refresh
    const queue = client.refreshTokenQueue;
    client.refreshTokenQueue = [];
    client.isRefreshing = false;
    pendingRefresh = null;
    queue.forEach((callback) =>
      newToken
        ? callback(newToken)
        : callback(
            null,
            isCanceled ? refreshError : new EarlyRefreshError(refreshError),
          ),
    );
    if (isCanceled) {
      throw refreshError;
    }
    return newToken;
  }

  return {
    fulfilled: async (config) => {
      const token = getToken();
      if (
        !enableRefreshToken ||
        !token ||
        (config as { __isRetryRequest?: boolean }).__isRetryRequest
      ) {
        return config;
      }

      const expiring = await isExpiring(token);
      // The check may be asynchronous, so the user may have logged out or in
      const currentToken = getToken();
      if (!currentToken) {
        throw new axios.CanceledError('Logged out during token check');
      }

      let newToken: null | string;
      if (currentToken !== token) {
        newToken = currentToken;
      } else if (!expiring) {
        return config;
      } else if (client.isReAuthenticating) {
        // The queue has already been flushed, nothing would release the request
        return config;
      } else if (pendingRefresh) {
        newToken = await pendingRefresh;
      } else if (client.isRefreshing) {
        newToken = await new Promise<string>((resolve, reject) => {
          client.refreshTokenQueue.push((refreshedToken, refreshError) => {
            if (refreshedToken) {
              resolve(refreshedToken);
            } else {
              reject(
                axios.isCancel(refreshError)
                  ? refreshError
                  : new TokenRefreshError(refreshError),
              );
            }
          });
        });
      } else if (token === cooldownToken && Date.now() < cooldownUntil) {
        return config;
      } else {
        pendingRefresh = refresh(token);
        newToken = await pendingRefresh;
      }

      // Axios runs request interceptors in reverse registration order while SSE
      // runs them in order, so the header may already hold the previous token.
      if (newToken) {
        config.headers.Authorization = formatToken(newToken);
      }
      return config;
    },
  };
};

export const authenticateResponseInterceptor = ({
  client,
  doReAuthenticate,
  doRefreshToken,
  enableRefreshToken,
  formatToken,
}: {
  client: RequestClient;
  doReAuthenticate: () => Promise<void>;
  /** 刷新 token。如果刷新期间已登出，应抛出 CanceledError，此时不会再执行 doReAuthenticate */
  doRefreshToken: () => Promise<string>;
  enableRefreshToken: boolean;
  formatToken: (token: string) => null | string;
}): ResponseInterceptorConfig => {
  const interceptor = {
    rejected: async (error: any): Promise<any> => {
      const { config, response } = error;
      // 如果不是 401 错误，或者请求因刷新 token 失败而未发送，直接抛出异常
      if (response?.status !== 401 || error instanceof TokenRefreshError) {
        throw error;
      }
      // 判断是否启用了 refreshToken 功能
      // 如果没有启用或者已经是重试请求了，直接跳转到重新登录
      if (!enableRefreshToken || config.__isRetryRequest) {
        await doReAuthenticate();
        throw error;
      }
      // 刷新已失败且正在重新认证，队列不会再被处理，直接抛出异常
      if (client.isReAuthenticating) {
        throw error;
      }
      // 如果正在刷新 token，则将请求加入队列，等待刷新完成
      if (client.isRefreshing) {
        return new Promise((resolve, reject) => {
          client.refreshTokenQueue.push((newToken, refreshError) => {
            if (refreshError instanceof EarlyRefreshError) {
              resolve(interceptor.rejected(error));
              return;
            }
            if (!newToken) {
              // Replaying the request without a token would only fail with
              // another 401 and start a second refresh attempt.
              reject(refreshError ?? new Error('Token refresh failed'));
              return;
            }
            config.headers.Authorization = formatToken(newToken);
            // Without the retry flag a queued request that keeps answering 401
            // would open a second refresh cycle once `isRefreshing` is false.
            config.__isRetryRequest = true;
            resolve(client.request(config.url, { ...config }));
          });
        });
      }

      // 标记开始刷新 token
      client.isRefreshing = true;
      // 标记当前请求为重试请求，避免无限循环
      config.__isRetryRequest = true;

      try {
        const newToken = await doRefreshToken();

        // 处理队列中的请求
        client.refreshTokenQueue.forEach((callback) => callback(newToken));
        // 清空队列
        client.refreshTokenQueue = [];

        return client.request(error.config.url, { ...error.config });
      } catch (refreshError) {
        // 如果刷新 token 失败，处理错误（如强制登出或跳转登录页面）
        client.refreshTokenQueue.forEach((callback) =>
          callback(null, refreshError),
        );
        client.refreshTokenQueue = [];
        // 刷新期间已登出，无需再次登出
        if (axios.isCancel(refreshError)) {
          throw refreshError;
        }
        console.error('Refresh token failed, please login again.');
        client.isReAuthenticating = true;
        await doReAuthenticate();

        throw refreshError;
      } finally {
        client.isReAuthenticating = false;
        client.isRefreshing = false;
      }
    },
  };
  return interceptor;
};

export const errorMessageResponseInterceptor = (
  makeErrorMessage?: MakeErrorMessageFn,
): ResponseInterceptorConfig => {
  return {
    rejected: (error: any) => {
      if (axios.isCancel(error)) {
        return Promise.reject(error);
      }

      const err: string = error?.toString?.() ?? '';
      let errMsg = '';
      if (err?.includes('Network Error')) {
        errMsg = $t('ui.fallback.http.networkError');
      } else if (error?.message?.includes?.('timeout')) {
        errMsg = $t('ui.fallback.http.requestTimeout');
      }
      if (errMsg) {
        makeErrorMessage?.(errMsg, error);
        return Promise.reject(error);
      }

      let errorMessage: string;
      const status = error?.response?.status;

      switch (status) {
        case 400: {
          errorMessage = $t('ui.fallback.http.badRequest');
          break;
        }
        case 401: {
          errorMessage = $t('ui.fallback.http.unauthorized');
          break;
        }
        case 403: {
          errorMessage = $t('ui.fallback.http.forbidden');
          break;
        }
        case 404: {
          errorMessage = $t('ui.fallback.http.notFound');
          break;
        }
        case 408: {
          errorMessage = $t('ui.fallback.http.requestTimeout');
          break;
        }
        default: {
          errorMessage = $t('ui.fallback.http.internalServerError');
        }
      }
      makeErrorMessage?.(errorMessage, error);
      return Promise.reject(error);
    },
  };
};
