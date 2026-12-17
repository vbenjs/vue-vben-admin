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

function authEvent(token: string) {
  return {
    node: { req: { headers: { authorization: `Bearer ${token}` } } },
  } as unknown as H3Event<EventHandlerRequest>;
}

async function loadJwtUtils() {
  vi.resetModules();
  return await import('./jwt-utils');
}

describe('jwt secrets', () => {
  beforeEach(() => {
    vi.stubEnv('ACCESS_TOKEN_SECRET', '');
    vi.stubEnv('REFRESH_TOKEN_SECRET', '');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('does not sign tokens with the secrets that used to be hardcoded', async () => {
    const { generateAccessToken, generateRefreshToken } = await loadJwtUtils();

    const accessToken = generateAccessToken(user);
    const refreshToken = generateRefreshToken(user);

    expect(() => jwt.verify(accessToken, 'access_token_secret')).toThrow(
      'invalid signature',
    );
    expect(() => jwt.verify(refreshToken, 'refresh_token_secret')).toThrow(
      'invalid signature',
    );
  });

  it('verifies tokens with the generated per-process secret', async () => {
    const { generateAccessToken, resolveJwtSecret } = await loadJwtUtils();

    const token = generateAccessToken(user);
    const decoded = jwt.verify(
      token,
      resolveJwtSecret('ACCESS_TOKEN_SECRET'),
    ) as jwt.JwtPayload;

    expect(decoded.username).toBe('vben');
  });

  it('uses the secret from the environment when it is set', async () => {
    vi.stubEnv('ACCESS_TOKEN_SECRET', 'configured-access-secret');
    const { generateAccessToken } = await loadJwtUtils();

    const token = generateAccessToken(user);

    expect(jwt.verify(token, 'configured-access-secret')).toMatchObject({
      username: 'vben',
    });
  });

  it('rejects a token forged with the old hardcoded secret', async () => {
    const { verifyAccessToken } = await loadJwtUtils();

    const forged = jwt.sign(user, 'access_token_secret', { expiresIn: '1h' });

    expect(verifyAccessToken(authEvent(forged))).toBeNull();
  });

  it('accepts a token signed by itself', async () => {
    const { generateAccessToken, verifyAccessToken } = await loadJwtUtils();

    const token = generateAccessToken(user);

    expect(verifyAccessToken(authEvent(token))).toMatchObject({
      username: 'vben',
    });
  });
});
