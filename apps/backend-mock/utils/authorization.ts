// 系统管理接口的访问规则。
// 单独放在这里是为了能在不启动 Nitro 的情况下直接测：中间件只做转发，
// 判定逻辑是纯函数。
export const ADMIN_PATH_PREFIXES = [
  '/api/system/dept/',
  '/api/system/menu/',
  '/api/system/role/',
  '/api/system/user/',
];

export const ADMIN_ROLES = ['admin', 'super'];

export interface AdminReadRequest {
  path: string;
  roles: string[] | undefined;
}

/**
 * 已登录账号读取管理接口但角色不够时返回 true。
 * 未登录（roles 为 undefined）返回 false，交给具体接口返回 401，
 * 这样匿名请求的响应码与加保护之前保持一致。
 *
 * 判定不看 HTTP 方法：`api/system/**` 下的读接口没有方法后缀，Nitro 会把
 * 任意方法都路由到同一个 handler，而 `1.api.ts` 只拦写操作，TRACE / HEAD
 * 之类的方法照样能拿到数据，所以这里必须覆盖全部方法。
 */
export function shouldForbidAdminRead({
  path,
  roles,
}: AdminReadRequest): boolean {
  if (!roles) {
    return false;
  }

  if (!ADMIN_PATH_PREFIXES.some((prefix) => path.startsWith(prefix))) {
    return false;
  }

  return !roles.some((role) => ADMIN_ROLES.includes(role));
}
