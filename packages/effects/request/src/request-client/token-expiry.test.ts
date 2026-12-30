import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { isJwtExpiring } from './token-expiry';

const NOW = 1_700_000_000;

function createJwt(claims: unknown) {
  const bytes = new TextEncoder().encode(JSON.stringify(claims));
  const payload = btoa(String.fromCodePoint(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
  return `header.${payload}.signature`;
}

describe('isJwtExpiring', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW * 1000);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([
    ['fresh', NOW + 61, false],
    ['inside the lead time', NOW + 60, true],
    ['already expired', NOW - 1, true],
  ])('checks a token that is %s', (_name, exp, expected) => {
    expect(isJwtExpiring(createJwt({ exp }))).toBe(expected);
  });

  it('uses a custom lead time', () => {
    const token = createJwt({ exp: NOW + 90 });
    expect(isJwtExpiring(token, 120)).toBe(true);
    expect(isJwtExpiring(token, 30)).toBe(false);
  });

  it('decodes base64url payloads with multi-byte claims', () => {
    const token = createJwt({ exp: NOW, name: '管理员', note: '??>>~~ÿÿ' });
    expect(token).toMatch(/[-_]/);
    expect(isJwtExpiring(token)).toBe(true);
  });

  it.each([
    ['opaque', 'opaque-token'],
    ['empty', ''],
    ['not base64', 'header.%%%.signature'],
    ['not JSON', `header.${btoa('text')}.signature`],
    ['a null payload', createJwt(null)],
    ['without exp', createJwt({ sub: '1' })],
    ['with a non-numeric exp', createJwt({ exp: String(NOW) })],
  ])('ignores a token that is %s', (_name, token) => {
    expect(isJwtExpiring(token)).toBe(false);
  });
});
