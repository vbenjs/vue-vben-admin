import axios from 'axios';
import MockAdapter from 'axios-mock-adapter';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  authenticateRequestInterceptor,
  authenticateResponseInterceptor,
  errorMessageResponseInterceptor,
} from './preset-interceptors';
import { RequestClient } from './request-client';

describe('authenticateRequestInterceptor', () => {
  let mock: MockAdapter;
  let currentToken: null | string;
  let sent: string[];

  beforeEach(() => {
    mock = new MockAdapter(axios);
    currentToken = 'old';
    sent = [];
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    mock.reset();
    vi.restoreAllMocks();
  });

  const delay = (ms: number) =>
    new Promise<void>((resolve) => setTimeout(resolve, ms));

  // Records the token of every request and answers 401 to the rejected one.
  function replyWith(rejectedToken?: string) {
    mock.onAny().reply(async (config) => {
      const token = String(config.headers?.Authorization);
      sent.push(`${config.url} ${token}`);
      await delay(20);
      return token === rejectedToken ? [401] : [200, {}];
    });
  }

  function createClient({
    doReAuthenticate = async () => {},
    doRefreshToken = async () => 'new',
    enableRefreshToken = true,
    headerFirst = true,
    shouldRefreshToken = (token: string) => token === 'old',
  }: {
    doReAuthenticate?: () => Promise<void>;
    doRefreshToken?: () => Promise<string>;
    enableRefreshToken?: boolean;
    headerFirst?: boolean;
    shouldRefreshToken?: (token: string) => boolean | Promise<boolean>;
  } = {}) {
    const client = new RequestClient();
    const reAuthenticate = vi.fn(doReAuthenticate);
    const makeErrorMessage = vi.fn();
    const refreshToken = vi.fn(async () => {
      await delay(100);
      currentToken = await doRefreshToken();
      return currentToken;
    });
    const options = {
      client,
      doRefreshToken: refreshToken,
      enableRefreshToken,
      formatToken: (token: string) => token,
    };
    const interceptors = [
      {
        fulfilled: (config: any) => {
          config.headers.Authorization = currentToken;
          return config;
        },
      },
      authenticateRequestInterceptor({
        ...options,
        getToken: () => currentToken,
        shouldRefreshToken,
      }),
    ];
    if (!headerFirst) {
      interceptors.reverse();
    }
    interceptors.forEach((item) => client.addRequestInterceptor(item));
    client.addResponseInterceptor(
      authenticateResponseInterceptor({
        ...options,
        doReAuthenticate: reAuthenticate,
      }),
    );
    client.addResponseInterceptor(
      errorMessageResponseInterceptor(makeErrorMessage),
    );
    return { client, makeErrorMessage, reAuthenticate, refreshToken };
  }

  it.each([true, false])(
    'refreshes once for concurrent requests (header interceptor first: %s)',
    async (headerFirst) => {
      replyWith();
      const { client, refreshToken } = createClient({ headerFirst });

      await Promise.all([client.get('/a'), client.get('/b')]);
      await client.get('/c');

      expect(refreshToken).toHaveBeenCalledTimes(1);
      expect(sent).toEqual(['/a new', '/b new', '/c new']);
      expect(client.isRefreshing).toBe(false);
    },
  );

  it.each([
    ['refresh is disabled', 'old', false],
    ['there is no token', null, true],
    ['the token is fresh', 'fresh', true],
  ])('does not refresh when %s', async (_name, token, enableRefreshToken) => {
    replyWith();
    currentToken = token;
    const { client, refreshToken } = createClient({ enableRefreshToken });

    await client.get('/a');

    expect(refreshToken).not.toHaveBeenCalled();
    expect(sent).toEqual([`/a ${token}`]);
  });

  it('uses the current token after a failed refresh and retries after a cooldown', async () => {
    replyWith();
    const now = vi.spyOn(Date, 'now').mockReturnValue(0);
    const { client, reAuthenticate, refreshToken } = createClient({
      doRefreshToken: () => Promise.reject(new Error('offline')),
    });

    await Promise.all([client.get('/a'), client.get('/b')]);
    await client.get('/c');

    expect(refreshToken).toHaveBeenCalledTimes(1);
    expect(reAuthenticate).not.toHaveBeenCalled();
    expect(sent).toEqual(['/a old', '/b old', '/c old']);

    now.mockReturnValue(10_000);
    await client.get('/d');

    expect(refreshToken).toHaveBeenCalledTimes(2);
  });

  it('retries after the cooldown when the refresh throws synchronously', async () => {
    replyWith();
    const now = vi.spyOn(Date, 'now').mockReturnValue(0);
    const client = new RequestClient();
    const doRefreshToken = vi.fn((): Promise<string> => {
      throw new Error('sync failure');
    });
    client.addRequestInterceptor(
      authenticateRequestInterceptor({
        client,
        doRefreshToken,
        enableRefreshToken: true,
        formatToken: (token) => token,
        getToken: () => currentToken,
        shouldRefreshToken: () => true,
      }),
    );

    await client.get('/a');
    now.mockReturnValue(10_000);
    await client.get('/b');

    expect(doRefreshToken).toHaveBeenCalledTimes(2);
  });

  it('sends the request with the current token when the check fails', async () => {
    replyWith();
    const { client, makeErrorMessage, refreshToken } = createClient({
      shouldRefreshToken: () => Promise.reject(new Error('check failed')),
    });

    await client.get('/a');

    expect(refreshToken).not.toHaveBeenCalled();
    expect(makeErrorMessage).not.toHaveBeenCalled();
    expect(sent).toEqual(['/a old']);
  });

  it('refreshes once per cooldown when new tokens also count as expiring', async () => {
    replyWith();
    const now = vi.spyOn(Date, 'now').mockReturnValue(0);
    const { client, refreshToken } = createClient({
      shouldRefreshToken: async () => true,
    });

    await client.get('/a');
    await client.get('/b');

    expect(refreshToken).toHaveBeenCalledTimes(1);
    expect(sent).toEqual(['/a new', '/b new']);

    now.mockReturnValue(10_000);
    await client.get('/c');

    expect(refreshToken).toHaveBeenCalledTimes(2);
  });

  it('re-authenticates 401 requests queued during a failed proactive refresh', async () => {
    replyWith('fresh');
    currentToken = 'fresh';
    const { client, reAuthenticate, refreshToken } = createClient({
      doRefreshToken: () => Promise.reject(new Error('refresh failed')),
    });

    const queued = Promise.allSettled([client.get('/a'), client.get('/b')]);
    await vi.waitUntil(() => sent.length === 2, { interval: 1 });
    currentToken = 'old';
    // Gets no 401 itself, like an SSE call, so only the queue can recover.
    await client.get('/trigger');

    const results = await queued;
    expect(results.map((result) => result.status)).toEqual([
      'rejected',
      'rejected',
    ]);
    expect(refreshToken).toHaveBeenCalledTimes(2);
    expect(reAuthenticate).toHaveBeenCalledTimes(1);
    expect(client.isRefreshing).toBe(false);
  });

  it.each([
    ['a 401 arrives during a proactive refresh', () => sent.length > 0],
    [
      'a request starts during a 401 refresh',
      (client: RequestClient) => client.isRefreshing,
    ],
  ])('shares the refresh when %s', async (_name, isReady) => {
    replyWith('fresh');
    currentToken = 'fresh';
    const { client, refreshToken } = createClient();

    const early = client.get('/early');
    await vi.waitUntil(() => isReady(client), { interval: 1 });
    currentToken = 'old';
    await Promise.all([early, client.get('/late')]);

    expect(refreshToken).toHaveBeenCalledTimes(1);
    expect(sent.toSorted()).toEqual([
      '/early fresh',
      '/early new',
      '/late new',
    ]);
  });

  it('rejects without sending when the awaited 401 refresh fails', async () => {
    replyWith('fresh');
    currentToken = 'fresh';
    // The refresh endpoint usually answers 401 itself. That response must not
    // send the waiting request into another refresh cycle.
    const refreshError = Object.assign(new Error('refresh failed'), {
      config: {},
      response: { status: 401 },
    });
    const { client, makeErrorMessage, reAuthenticate, refreshToken } =
      createClient({ doRefreshToken: () => Promise.reject(refreshError) });

    const early = client.get('/early');
    await vi.waitUntil(() => client.isRefreshing, { interval: 1 });
    currentToken = 'old';
    const late = client.get('/late');

    await expect(early).rejects.toBe(refreshError);
    await expect(late).rejects.toMatchObject({ cause: refreshError });
    expect(refreshToken).toHaveBeenCalledTimes(1);
    expect(reAuthenticate).toHaveBeenCalledTimes(1);
    expect(makeErrorMessage).toHaveBeenCalledTimes(2);
    expect(sent).toEqual(['/early fresh']);
  });

  it('does not wait for a refresh that failed while an async check was running', async () => {
    replyWith('fresh');
    currentToken = 'fresh';
    let finishCheck = (_expiring: boolean) => {};
    let finishReAuthenticate = () => {};
    const { client, reAuthenticate } = createClient({
      doReAuthenticate: () => {
        currentToken = null;
        return new Promise((resolve) => {
          finishReAuthenticate = resolve;
        });
      },
      doRefreshToken: () => Promise.reject(new Error('refresh failed')),
      shouldRefreshToken: (token) =>
        token === 'old' &&
        new Promise<boolean>((resolve) => {
          finishCheck = resolve;
        }),
    });

    const early = client.get('/early');
    await vi.waitUntil(() => client.isRefreshing, { interval: 1 });
    currentToken = 'old';
    const late = client.get('/late');
    await vi.waitUntil(() => reAuthenticate.mock.calls.length > 0);

    // The queue is flushed, but `isRefreshing` stays true until this finishes.
    finishCheck(true);
    await expect(late).rejects.toMatchObject({ code: 'ERR_CANCELED' });
    expect(client.isRefreshing).toBe(true);

    finishReAuthenticate();
    await expect(early).rejects.toThrow('refresh failed');
  });

  it.each([true, false])(
    'follows a logout or new login during an async check (expiring: %s)',
    async (expiring) => {
      replyWith();
      let finishCheck = (_expiring: boolean) => {};
      const { client, makeErrorMessage, refreshToken } = createClient({
        // The header is set before the check, as in requestSSE
        headerFirst: false,
        shouldRefreshToken: () =>
          new Promise<boolean>((resolve) => {
            finishCheck = resolve;
          }),
      });
      const requestWhile = async (token: null | string) => {
        currentToken = 'old';
        const check = finishCheck;
        const request = client.get('/a');
        await vi.waitUntil(() => finishCheck !== check, { interval: 1 });
        currentToken = token;
        finishCheck(expiring);
        return request;
      };

      await expect(requestWhile(null)).rejects.toMatchObject({
        code: 'ERR_CANCELED',
      });
      expect(sent).toEqual([]);

      await requestWhile('new-login');
      expect(sent).toEqual(['/a new-login']);
      expect(refreshToken).not.toHaveBeenCalled();
      expect(makeErrorMessage).not.toHaveBeenCalled();
    },
  );

  it('settles requests that arrive while re-authentication is pending', async () => {
    replyWith('old');
    let finishReAuthenticate = () => {};
    const { client, reAuthenticate, refreshToken } = createClient({
      // Unlike the templates, this keeps the token until it finishes
      doReAuthenticate: () =>
        new Promise((resolve) => {
          finishReAuthenticate = resolve;
        }),
      doRefreshToken: () => Promise.reject(new Error('refresh failed')),
    });

    const early = client.get('/early');
    await vi.waitUntil(() => reAuthenticate.mock.calls.length > 0);
    refreshToken.mockClear();

    await expect(client.get('/late')).rejects.toMatchObject({
      response: { status: 401 },
    });
    expect(refreshToken).not.toHaveBeenCalled();
    expect(client.isRefreshing).toBe(true);

    finishReAuthenticate();
    await expect(early).rejects.toThrow('refresh failed');
    expect(reAuthenticate).toHaveBeenCalledTimes(1);
    expect(client.isReAuthenticating).toBe(false);
  });

  it.each([
    ['proactive', () => sent.length > 0],
    ['401', (client: RequestClient) => client.isRefreshing],
  ])(
    'cancels waiting requests after a logout during a %s refresh',
    async (_name, isReady) => {
      replyWith('fresh');
      currentToken = 'fresh';
      const { client, makeErrorMessage, reAuthenticate, refreshToken } =
        createClient({
          doRefreshToken: () => {
            currentToken = null;
            return Promise.reject(new axios.CanceledError('logged out'));
          },
        });

      const early = client.get('/early');
      await vi.waitUntil(() => isReady(client), { interval: 1 });
      currentToken = 'old';
      const results = await Promise.allSettled([early, client.get('/late')]);

      expect(
        results.map((item) => 'reason' in item && axios.isCancel(item.reason)),
      ).toEqual([true, true]);
      expect(sent).toEqual(['/early fresh']);
      expect(refreshToken).toHaveBeenCalledTimes(1);
      expect(reAuthenticate).not.toHaveBeenCalled();
      expect(makeErrorMessage).not.toHaveBeenCalled();
      expect(client.isRefreshing).toBe(false);
    },
  );

  it('skips the check for retried requests', async () => {
    replyWith('fresh');
    currentToken = 'fresh';
    // The replay carries a token that would otherwise be refreshed again.
    const { client, refreshToken } = createClient({
      doRefreshToken: async () => 'old',
    });

    await client.get('/a');

    expect(refreshToken).toHaveBeenCalledTimes(1);
    expect(sent).toEqual(['/a fresh', '/a old']);
  });
});

describe('authenticateResponseInterceptor', () => {
  let mock: MockAdapter;

  beforeEach(() => {
    mock = new MockAdapter(axios);
  });

  afterEach(() => {
    mock.reset();
  });

  function createClient(
    doRefreshToken: () => Promise<string>,
    getToken: () => null | string = () => null,
  ) {
    const client = new RequestClient();
    const reAuthenticate = vi.fn(async () => {});
    // Applications attach the current token in a request interceptor, which is
    // also how the retried request picks up the refreshed token.
    client.addRequestInterceptor({
      fulfilled: (config) => {
        const token = getToken();
        if (token) {
          config.headers.Authorization = `Bearer ${token}`;
        }
        return config;
      },
    });
    client.addResponseInterceptor(
      authenticateResponseInterceptor({
        client,
        doReAuthenticate: reAuthenticate,
        doRefreshToken,
        enableRefreshToken: true,
        formatToken: (token) => (token ? `Bearer ${token}` : null),
      }),
    );
    return { client, reAuthenticate };
  }

  it('fails the queued requests when the token refresh fails', async () => {
    const refreshToken = vi.fn(
      () =>
        new Promise<string>((_resolve, reject) => {
          setTimeout(() => {
            reject(new Error('refresh failed'));
          }, 100);
        }),
    );
    const { client, reAuthenticate } = createClient(refreshToken);

    const calls: string[] = [];
    mock.onGet('/initiator').reply(() => {
      calls.push('/initiator');
      return [401];
    });
    // Arrives while the refresh is still in flight, so it waits in the queue.
    mock.onGet('/queued').reply(
      () =>
        new Promise((resolve) => {
          setTimeout(() => {
            calls.push('/queued');
            resolve([401]);
          }, 20);
        }),
    );

    const results = await Promise.allSettled([
      client.get('/initiator'),
      client.get('/queued'),
    ]);

    expect(results.map((result) => result.status)).toEqual([
      'rejected',
      'rejected',
    ]);
    // One failed refresh must not start another one from the queue, and every
    // queued request must fail instead of being replayed without a token.
    expect(refreshToken).toHaveBeenCalledTimes(1);
    expect(reAuthenticate).toHaveBeenCalledTimes(1);
    expect(calls).toEqual(['/initiator', '/queued']);
  });

  it('replays the queued requests with the refreshed token', async () => {
    let currentToken: null | string = null;
    const refreshToken = vi.fn(
      () =>
        new Promise<string>((resolve) => {
          setTimeout(() => {
            currentToken = 'new-token';
            resolve('new-token');
          }, 100);
        }),
    );
    const { client, reAuthenticate } = createClient(
      refreshToken,
      () => currentToken,
    );

    const initiatorHeaders: (null | string)[] = [];
    const queuedHeaders: (null | string)[] = [];

    mock.onGet('/initiator').reply((config) => {
      const authorization = (config.headers?.Authorization as string) ?? null;
      initiatorHeaders.push(authorization);
      return authorization === 'Bearer new-token' ? [200, {}] : [401];
    });
    mock.onGet('/queued').reply((config) => {
      const authorization = (config.headers?.Authorization as string) ?? null;
      queuedHeaders.push(authorization);
      if (authorization === 'Bearer new-token') {
        return [200, {}];
      }
      return new Promise((resolve) => {
        setTimeout(() => resolve([401]), 20);
      });
    });

    await Promise.all([client.get('/initiator'), client.get('/queued')]);

    expect(refreshToken).toHaveBeenCalledTimes(1);
    expect(reAuthenticate).not.toHaveBeenCalled();
    expect(initiatorHeaders).toEqual([null, 'Bearer new-token']);
    expect(queuedHeaders).toEqual([null, 'Bearer new-token']);
  });

  it('does not start a second refresh when a replayed queued request fails again', async () => {
    let currentToken: null | string = null;
    const refreshToken = vi.fn(
      () =>
        new Promise<string>((resolve) => {
          setTimeout(() => {
            currentToken = 'new-token';
            resolve('new-token');
          }, 100);
        }),
    );
    const { client, reAuthenticate } = createClient(
      refreshToken,
      () => currentToken,
    );

    const queuedHeaders: (null | string)[] = [];
    mock.onGet('/initiator').reply((config) => {
      return config.headers?.Authorization === 'Bearer new-token'
        ? [200, {}]
        : [401];
    });
    // This endpoint keeps answering 401 even with the refreshed token, so its
    // replay must count as a retry instead of opening another refresh cycle.
    mock.onGet('/queued').reply((config) => {
      queuedHeaders.push((config.headers?.Authorization as string) ?? null);
      return new Promise((resolve) => {
        setTimeout(() => resolve([401]), 20);
      });
    });

    const results = await Promise.allSettled([
      client.get('/initiator'),
      client.get('/queued'),
    ]);

    expect(results.map((result) => result.status)).toEqual([
      'fulfilled',
      'rejected',
    ]);
    expect(refreshToken).toHaveBeenCalledTimes(1);
    expect(queuedHeaders).toEqual([null, 'Bearer new-token']);
    expect(reAuthenticate).toHaveBeenCalledTimes(1);
  });
});
