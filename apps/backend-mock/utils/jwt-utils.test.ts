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
    const { generateAccessToken } = await import('./jwt-utils');

    const token = generateAccessToken(user);

    expect(jwt.verify(token, 'env-access-secret')).toMatchObject({
      username: 'vben',
    });
  });

  it('rejects a token signed with the previously committed secret', async () => {
    vi.stubEnv('ACCESS_TOKEN_SECRET', 'env-access-secret');
    const { verifyAccessToken } = await import('./jwt-utils');

    const forged = jwt.sign(user, 'access_token_secret');

    expect(verifyAccessToken(eventWithToken(forged))).toBeNull();
  });
});
