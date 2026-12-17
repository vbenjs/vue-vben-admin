import type { EventHandlerRequest, H3Event } from 'h3';

import type { UserInfo } from './mock-data';

import { randomBytes } from 'node:crypto';
import process from 'node:process';

import { getHeader } from 'h3';
import jwt from 'jsonwebtoken';

import { MOCK_USERS } from './mock-data';

const secretCache = new Map<string, string>();

/**
 * Resolves a signing secret from the environment.
 *
 * Fixed secrets shipped in the repository let anyone who reads the source
 * forge tokens for a running mock backend. Without an environment variable a
 * random secret is generated for the current process instead, so local
 * development keeps working and tokens from a previous run are rejected.
 */
export function resolveJwtSecret(name: string): string {
  const cached = secretCache.get(name);
  if (cached) {
    return cached;
  }
  const configured = process.env[name]?.trim();
  const secret = configured || randomBytes(32).toString('hex');
  if (!configured) {
    console.warn(
      `[backend-mock] ${name} is not set, using a random secret for this process. Tokens issued before a restart will be rejected.`,
    );
  }
  secretCache.set(name, secret);
  return secret;
}

const ACCESS_TOKEN_SECRET = resolveJwtSecret('ACCESS_TOKEN_SECRET');
const REFRESH_TOKEN_SECRET = resolveJwtSecret('REFRESH_TOKEN_SECRET');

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
