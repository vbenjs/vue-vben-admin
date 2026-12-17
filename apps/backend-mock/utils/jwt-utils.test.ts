import type { UserInfo } from './mock-data';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import jwt from 'jsonwebtoken';

import { MOCK_USERS } from './mock-data';
import {
  generateAccessToken,
  generateRefreshToken,
  verifyAccessToken,
  verifyRefreshToken,
} from './jwt-utils';

const LEGACY_ACCESS_SECRET = 'access_token_secret';
const LEGACY_REFRESH_SECRET = 'refresh_token_secret';

const user = MOCK_USERS[0] as UserInfo;
const otherUser = MOCK_USERS.find((item) => item.username !== user.username)!;

function eventWithBearer(token: string) {
  return {
    node: { req: { headers: { authorization: `Bearer ${token}` } } },
  } as any;
}

const savedEnv = {
  access: process.env.ACCESS_TOKEN_SECRET,
  refresh: process.env.REFRESH_TOKEN_SECRET,
};

beforeEach(() => {
  delete process.env.ACCESS_TOKEN_SECRET;
  delete process.env.REFRESH_TOKEN_SECRET;
});

afterEach(() => {
  if (savedEnv.access === undefined) {
    delete process.env.ACCESS_TOKEN_SECRET;
  } else {
    process.env.ACCESS_TOKEN_SECRET = savedEnv.access;
  }
  if (savedEnv.refresh === undefined) {
    delete process.env.REFRESH_TOKEN_SECRET;
  } else {
    process.env.REFRESH_TOKEN_SECRET = savedEnv.refresh;
  }
});

describe('jwt-utils token secrets', () => {
  it('does not accept access tokens forged with the old public secret', () => {
    const forged = jwt.sign({ username: user.username }, LEGACY_ACCESS_SECRET, {
      expiresIn: '7d',
    });
    expect(verifyAccessToken(eventWithBearer(forged))).toBeNull();
  });

  it('does not accept refresh tokens forged with the old public secret', () => {
    const forged = jwt.sign(
      { username: user.username },
      LEGACY_REFRESH_SECRET,
      { expiresIn: '30d' },
    );
    expect(verifyRefreshToken(forged)).toBeNull();
  });

  it('signs new tokens with a secret other than the old public value when env is unset', () => {
    const accessToken = generateAccessToken(user);
    const refreshToken = generateRefreshToken(user);
    expect(() => jwt.verify(accessToken, LEGACY_ACCESS_SECRET)).toThrow();
    expect(() => jwt.verify(refreshToken, LEGACY_REFRESH_SECRET)).toThrow();
    expect(verifyAccessToken(eventWithBearer(accessToken))?.username).toBe(
      user.username,
    );
    expect(verifyRefreshToken(refreshToken)?.username).toBe(user.username);
  });

  it('uses ACCESS_TOKEN_SECRET and REFRESH_TOKEN_SECRET from the environment when set', () => {
    process.env.ACCESS_TOKEN_SECRET = 'env-access-secret';
    process.env.REFRESH_TOKEN_SECRET = 'env-refresh-secret';

    const accessToken = generateAccessToken(user);
    const refreshToken = generateRefreshToken(user);
    expect(jwt.verify(accessToken, 'env-access-secret')).toBeTruthy();
    expect(jwt.verify(refreshToken, 'env-refresh-secret')).toBeTruthy();

    const forgedWithEnv = jwt.sign(
      { username: otherUser.username },
      'env-access-secret',
    );
    expect(verifyAccessToken(eventWithBearer(forgedWithEnv))?.username).toBe(
      otherUser.username,
    );
    expect(
      verifyRefreshToken(
        jwt.sign({ username: otherUser.username }, 'env-refresh-secret'),
      )?.username,
    ).toBe(otherUser.username);

    const forgedWithLegacy = jwt.sign(
      { username: otherUser.username },
      LEGACY_ACCESS_SECRET,
    );
    expect(verifyAccessToken(eventWithBearer(forgedWithLegacy))).toBeNull();
  });

  it('keeps access and refresh signing keys separate', () => {
    process.env.ACCESS_TOKEN_SECRET = 'env-access-secret';
    process.env.REFRESH_TOKEN_SECRET = 'env-refresh-secret';

    const accessToken = generateAccessToken(user);
    const refreshToken = generateRefreshToken(user);
    expect(verifyRefreshToken(accessToken)).toBeNull();
    expect(verifyAccessToken(eventWithBearer(refreshToken))).toBeNull();
  });

  it('keeps the null-versus-userinfo contract expected by authorization tests', () => {
    expect(verifyAccessToken(eventWithBearer('not-a-jwt'))).toBeNull();
    expect(verifyRefreshToken('not-a-jwt')).toBeNull();
  });
});
