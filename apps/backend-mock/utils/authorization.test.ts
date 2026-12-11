import { describe, expect, it } from 'vitest';

import { shouldForbidAdminRead } from './authorization';

describe('shouldForbidAdminRead', () => {
  it('forbids a plain user from reading the user list', () => {
    expect(
      shouldForbidAdminRead({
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
      expect(shouldForbidAdminRead({ path, roles: ['user'] })).toBe(true);
    }
  });

  it('allows super and admin', () => {
    for (const role of ['super', 'admin']) {
      expect(
        shouldForbidAdminRead({
          path: '/api/system/user/list',
          roles: [role],
        }),
      ).toBe(false);
    }
  });

  it('leaves anonymous requests to the handlers so they keep returning 401', () => {
    expect(
      shouldForbidAdminRead({
        path: '/api/system/user/list',
        roles: undefined,
      }),
    ).toBe(false);
  });

  it('does not depend on the HTTP method, since every verb reaches the handler', () => {
    // TRACE 与 GET 走同一个 handler，而演示环境的写操作拦截只覆盖
    // DELETE/PATCH/POST/PUT，所以角色判定必须对所有方法生效。
    for (const path of [
      '/api/system/user/list',
      '/api/system/role/list',
      '/api/system/menu/list',
      '/api/system/dept/list',
    ]) {
      expect(shouldForbidAdminRead({ path, roles: ['user'] })).toBe(true);
    }
  });

  it('keeps the endpoints used by every account open', () => {
    for (const path of [
      '/api/auth/codes',
      '/api/menu/all',
      '/api/dict/all',
      '/api/dict/data',
      '/api/status',
      '/api/system/dict/type/list',
      '/api/system/dict/data/list',
    ]) {
      expect(shouldForbidAdminRead({ path, roles: ['user'] })).toBe(false);
    }
  });
});
