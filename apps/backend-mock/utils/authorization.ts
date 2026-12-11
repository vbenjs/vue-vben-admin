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
  method: string;
  path: string;
  roles: string[] | undefined;
}

/**
 * 已登录账号读取管理接口但角色不够时返回 true。
 * 未登录（roles 为 undefined）返回 false，交给具体接口返回 401，
 * 这样匿名请求的响应码与加保护之前保持一致。
 */
export function shouldForbidAdminRead({
  method,
  path,
  roles,
}: AdminReadRequest): boolean {
  if (method !== 'GET' || !roles) {
    return false;
  }

  if (!ADMIN_PATH_PREFIXES.some((prefix) => path.startsWith(prefix))) {
    return false;
  }

  return !roles.some((role) => ADMIN_ROLES.includes(role));
}
