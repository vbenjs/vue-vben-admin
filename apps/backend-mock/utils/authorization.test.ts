import { describe, expect, it } from 'vitest';

import { shouldForbidAdminRead } from './authorization';

describe('shouldForbidAdminRead', () => {
  it('forbids a plain user from reading the user list', () => {
    expect(
      shouldForbidAdminRead({
        method: 'GET',
        path: '/api/system/user/list',
        roles: ['user'],
      }),
    ).toBe(true);
  });

  it('forbids a plain user from reading roles, menus and departments', () => {
    for (const path of [
      '/api/system/role/list',
      '/api/system/menu/list',
      '/api/system/dept/list',
    ]) {
      expect(
        shouldForbidAdminRead({ method: 'GET', path, roles: ['user'] }),
      ).toBe(true);
    }
  });

  it('allows super and admin', () => {
    for (const role of ['super', 'admin']) {
      expect(
        shouldForbidAdminRead({
          method: 'GET',
          path: '/api/system/user/list',
          roles: [role],
        }),
      ).toBe(false);
    }
  });

  it('leaves anonymous requests to the handlers so they keep returning 401', () => {
    expect(
      shouldForbidAdminRead({
        method: 'GET',
        path: '/api/system/user/list',
        roles: undefined,
      }),
    ).toBe(false);
  });

  it('ignores non-GET methods, which the demo middleware already rejects', () => {
    expect(
      shouldForbidAdminRead({
        method: 'POST',
        path: '/api/system/user/.post',
        roles: ['user'],
      }),
    ).toBe(false);
  });

  it('keeps the endpoints used by every account open', () => {
    for (const path of [
      '/api/auth/codes',
      '/api/menu/all',
      '/api/dict/all',
      '/api/dict/data',
      '/api/status',
    ]) {
      expect(
        shouldForbidAdminRead({ method: 'GET', path, roles: ['user'] }),
      ).toBe(false);
    }
  });
});
