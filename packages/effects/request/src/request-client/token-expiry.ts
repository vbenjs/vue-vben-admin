/**
 * 判断 JWT 是否已过期或即将过期。
 * 无法解析的 token（非 JWT、格式错误、没有 exp）一律返回 false，仍由 401 响应拦截器处理。
 * @param token - 访问令牌
 * @param leadSeconds - 提前量（秒），需要小于 token 的有效期
 */
export function isJwtExpiring(token: string, leadSeconds = 60): boolean {
  const payload = token.split('.')[1];
  if (!payload) {
    return false;
  }
  try {
    // Only the numeric `exp` is read, so multi-byte claims need no UTF-8 decoding.
    const claims = JSON.parse(
      atob(payload.replaceAll('-', '+').replaceAll('_', '/')),
    );
    return (
      typeof claims?.exp === 'number' &&
      claims.exp * 1000 - Date.now() <= leadSeconds * 1000
    );
  } catch {
    return false;
  }
}
