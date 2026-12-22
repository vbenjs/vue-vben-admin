import type { EventHandlerRequest, H3Event } from 'h3';

import type { UserInfo } from './mock-data';

import jwt from 'jsonwebtoken';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const user: UserInfo = {
  id: 0,
  password: '123456',
  realName: 'Vben',
  roles: ['super'],
  username: 'vben',
};

const eventWithToken = (token: string) =>
  ({
    node: { req: { headers: { authorization: `Bearer ${token}` } } },
  }) as unknown as H3Event<EventHandlerRequest>;

describe('jwt-utils', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv('ACCESS_TOKEN_SECRET', '');
    vi.stubEnv('REFRESH_TOKEN_SECRET', '');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('does not sign tokens with the previously committed secret', async () => {
    const { generateAccessToken } = await import('./jwt-utils');

    const token = generateAccessToken(user);

    expect(() => jwt.verify(token, 'access_token_secret')).toThrow(
      /invalid signature/,
    );
  });

  it('accepts its own access token', async () => {
    const { generateAccessToken, verifyAccessToken } =
      await import('./jwt-utils');

    expect(
      verifyAccessToken(eventWithToken(generateAccessToken(user))),
    ).toMatchObject({
      username: 'vben',
    });
  });

  it('signs with ACCESS_TOKEN_SECRET from the environment when it is set', async () => {
    vi.stubEnv('ACCESS_TOKEN_SECRET', 'env-access-secret');
    vi.stubEnv('REFRESH_TOKEN_SECRET', 'env-refresh-secret');
    const { generateAccessToken } = await import('./jwt-utils');

    const token = generateAccessToken(user);

    expect(jwt.verify(token, 'env-access-secret')).toMatchObject({
      username: 'vben',
    });
  });

  it('preserves surrounding whitespace in configured signing keys', async () => {
    const access = ' access-key ';
    const refresh = ' refresh-key ';
    vi.stubEnv('ACCESS_TOKEN_SECRET', access);
    vi.stubEnv('REFRESH_TOKEN_SECRET', refresh);
    const { generateAccessToken, generateRefreshToken } =
      await import('./jwt-utils');

    expect(jwt.verify(generateAccessToken(user), access)).toMatchObject({
      username: user.username,
    });
    expect(jwt.verify(generateRefreshToken(user), refresh)).toMatchObject({
      username: user.username,
    });
  });

  it('rejects a token signed with the previously committed secret', async () => {
    vi.stubEnv('ACCESS_TOKEN_SECRET', 'env-access-secret');
    vi.stubEnv('REFRESH_TOKEN_SECRET', 'env-refresh-secret');
    const { verifyAccessToken } = await import('./jwt-utils');

    const forged = jwt.sign(user, 'access_token_secret');

    expect(verifyAccessToken(eventWithToken(forged))).toBeNull();
  });

  it('rejects configured values equal to the previously committed secrets', async () => {
    vi.stubEnv('ACCESS_TOKEN_SECRET', ' access_token_secret ');
    vi.stubEnv('REFRESH_TOKEN_SECRET', 'env-refresh-secret');
    await expect(import('./jwt-utils')).rejects.toThrow(
      /previously committed mock secret/,
    );
  });

  it('rejects a configuration where access and refresh secrets are identical', async () => {
    vi.stubEnv('ACCESS_TOKEN_SECRET', 'same-secret');
    vi.stubEnv('REFRESH_TOKEN_SECRET', ' same-secret ');
    await expect(import('./jwt-utils')).rejects.toThrow(
      /must be different values/,
    );
  });

  it('rejects a token signed with the previous public value when env is set', async () => {
    vi.stubEnv('ACCESS_TOKEN_SECRET', 'env-access-secret');
    vi.stubEnv('REFRESH_TOKEN_SECRET', 'env-refresh-secret');
    const { verifyRefreshToken } = await import('./jwt-utils');

    const forged = jwt.sign(user, 'refresh_token_secret');
    expect(verifyRefreshToken(forged)).toBeNull();
  });
});
