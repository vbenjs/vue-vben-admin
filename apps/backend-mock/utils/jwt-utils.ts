import type { EventHandlerRequest, H3Event } from 'h3';

import type { UserInfo } from './mock-data';

import { randomBytes } from 'node:crypto';

import { getHeader } from 'h3';
import jwt from 'jsonwebtoken';

import { MOCK_USERS } from './mock-data';

const LEGACY_MOCK_SECRETS = new Set([
  'access_token_secret',
  'refresh_token_secret',
]);

type SecretName = 'ACCESS_TOKEN_SECRET' | 'REFRESH_TOKEN_SECRET';

/**
 * The mock backend is for local development only and must never be deployed.
 * The secrets come from the environment; when they are not set, a random
 * value per process is used so tokens can not be forged with a known secret.
 * Public values that were previously committed to this repository are rejected
 * even when they are explicitly configured.
 */
function resolveSecret(name: SecretName): string {
  const configured = process.env[name];
  if (!configured?.trim()) {
    return randomBytes(32).toString('hex');
  }
  if (LEGACY_MOCK_SECRETS.has(configured.trim())) {
    throw new Error(`${name} must not use a previously committed mock secret.`);
  }
  return configured;
}

const ACCESS_TOKEN_SECRET = resolveSecret('ACCESS_TOKEN_SECRET');
const REFRESH_TOKEN_SECRET = resolveSecret('REFRESH_TOKEN_SECRET');

if (ACCESS_TOKEN_SECRET.trim() === REFRESH_TOKEN_SECRET.trim()) {
  throw new Error(
    'ACCESS_TOKEN_SECRET and REFRESH_TOKEN_SECRET must be different values.',
  );
}

export interface UserPayload extends UserInfo {
  iat: number;
  exp: number;
}

export function generateAccessToken(user: UserInfo) {
  return jwt.sign(user, ACCESS_TOKEN_SECRET, { expiresIn: '7d' });
}

export function generateRefreshToken(user: UserInfo) {
  return jwt.sign(user, REFRESH_TOKEN_SECRET, {
    expiresIn: '30d',
  });
}

export function verifyAccessToken(
  event: H3Event<EventHandlerRequest>,
): null | Omit<UserInfo, 'password'> {
  const authHeader = getHeader(event, 'Authorization');
  if (!authHeader?.startsWith('Bearer')) {
    return null;
  }

  const tokenParts = authHeader.split(' ');
  if (tokenParts.length !== 2) {
    return null;
  }
  const token = tokenParts[1] as string;
  try {
    const decoded = jwt.verify(
      token,
      ACCESS_TOKEN_SECRET,
    ) as unknown as UserPayload;

    const username = decoded.username;
    const user = MOCK_USERS.find((item) => item.username === username);
    if (!user) {
      return null;
    }
    const { password: _pwd, ...userinfo } = user;
    return userinfo;
  } catch {
    return null;
  }
}

export function verifyRefreshToken(
  token: string,
): null | Omit<UserInfo, 'password'> {
  try {
    const decoded = jwt.verify(token, REFRESH_TOKEN_SECRET) as UserPayload;
    const username = decoded.username;
    const user = MOCK_USERS.find(
      (item) => item.username === username,
    ) as UserInfo;
    if (!user) {
      return null;
    }
    const { password: _pwd, ...userinfo } = user;
    return userinfo;
  } catch {
    return null;
  }
}
