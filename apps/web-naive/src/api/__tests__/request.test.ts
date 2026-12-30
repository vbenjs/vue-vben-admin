import { useAccessStore } from '@vben/stores';

import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { refreshTokenApi } from '../core';
import { requestClient } from '../request';

const mocks = vi.hoisted(() => ({ logout: vi.fn() }));

vi.mock('@vben/hooks', () => ({
  useAppConfig: () => ({ apiURL: 'http://localhost' }),
}));

vi.mock('@vben/preferences', () => ({
  preferences: { app: { enableRefreshToken: true, locale: 'en-US' } },
}));

vi.mock('#/adapter/naive', () => ({ message: { error: vi.fn() } }));

vi.mock('#/store', () => ({
  useAuthStore: () => ({ logout: mocks.logout }),
}));

vi.mock('../core', () => ({ refreshTokenApi: vi.fn() }));

describe('requestClient token refresh', () => {
  const adapter = vi.fn(async (config: any) => ({
    config,
    data: { code: 0, data: config.headers.Authorization },
    headers: {},
    status: 200,
    statusText: 'OK',
  }));

  let tokenId = 0;

  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();
    // Unique per test, a token is not refreshed again during the cooldown
    tokenId += 1;
    const payload = btoa(JSON.stringify({ exp: tokenId }));
    useAccessStore().setAccessToken(`header.${payload}.signature`);
  });

  // Starts a request and runs `onRefresh` before the refresh settles.
  function requestWhile(onRefresh: () => void, refreshError?: Error) {
    vi.mocked(refreshTokenApi).mockImplementation(async () => {
      onRefresh();
      if (refreshError) {
        throw refreshError;
      }
      return { data: 'refreshed', status: 0 };
    });
    return requestClient.get('/a', { adapter });
  }

  it('stores the refreshed token', async () => {
    await expect(requestWhile(() => {})).resolves.toBe('Bearer refreshed');
    expect(useAccessStore().accessToken).toBe('refreshed');
  });

  it('sends the request with the current token when the refresh fails', async () => {
    const token = useAccessStore().accessToken;
    await expect(requestWhile(() => {}, new Error('offline'))).resolves.toBe(
      `Bearer ${token}`,
    );
    expect(useAccessStore().accessToken).toBe(token);
  });

  describe.each([
    ['succeeds', undefined],
    ['fails', new Error('offline')],
  ])('when the refresh %s', (_name, refreshError) => {
    it('cancels the request after a logout', async () => {
      await expect(
        requestWhile(() => useAccessStore().$reset(), refreshError),
      ).rejects.toMatchObject({ code: 'ERR_CANCELED' });
      expect(useAccessStore().accessToken).toBeNull();
      expect(adapter).not.toHaveBeenCalled();
      expect(mocks.logout).not.toHaveBeenCalled();
    });

    it('keeps the token of a new login', async () => {
      await expect(
        requestWhile(
          () => useAccessStore().setAccessToken('new-login'),
          refreshError,
        ),
      ).resolves.toBe('Bearer new-login');
      expect(useAccessStore().accessToken).toBe('new-login');
    });
  });
});
