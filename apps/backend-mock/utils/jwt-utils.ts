import type { EventHandlerRequest, H3Event } from 'h3';

import type { UserInfo } from './mock-data';

import { randomBytes } from 'node:crypto';

import { getHeader } from 'h3';
import jwt from 'jsonwebtoken';

import { MOCK_USERS } from './mock-data';

// The mock backend is for local development only and must not be exposed on a
// public network. Token secrets are read from the environment with no
// committed default; when a variable is unset, a random per-process secret is
// generated so the mock server never runs with a publicly known signing key.
type SecretName = 'ACCESS_TOKEN_SECRET' | 'REFRESH_TOKEN_SECRET';

const ephemeralSecrets: Partial<Record<SecretName, string>> = {};
const warnedSecrets = new Set<SecretName>();

function resolveSecret(name: SecretName): string {
  const value = process.env[name]?.trim();
  if (value) {
    return value;
  }
  if (!warnedSecrets.has(name)) {
    warnedSecrets.add(name);
    console.warn(
      `[backend-mock] ${name} is not set; using a random per-process secret. ` +
        `Tokens will be invalidated when the server restarts. ` +
        `Set ${name} to keep mock tokens valid across restarts.`,
    );
  }
  ephemeralSecrets[name] ??= randomBytes(32).toString('hex');
  return ephemeralSecrets[name];
}

export interface UserPayload extends UserInfo {
  iat: number;
  exp: number;
}

export function generateAccessToken(user: UserInfo) {
  return jwt.sign(user, resolveSecret('ACCESS_TOKEN_SECRET'), {
    expiresIn: '7d',
  });
}

export function generateRefreshToken(user: UserInfo) {
  return jwt.sign(user, resolveSecret('REFRESH_TOKEN_SECRET'), {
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
      resolveSecret('ACCESS_TOKEN_SECRET'),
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
    const decoded = jwt.verify(
      token,
      resolveSecret('REFRESH_TOKEN_SECRET'),
    ) as UserPayload;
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
