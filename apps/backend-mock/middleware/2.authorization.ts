import { defineEventHandler } from 'h3';
import { shouldForbidAdminRead } from '~/utils/authorization';
import { verifyAccessToken } from '~/utils/jwt-utils';
import { forbiddenResponse } from '~/utils/response';

export default defineEventHandler((event) => {
  const userinfo = verifyAccessToken(event);

  if (
    shouldForbidAdminRead({
      method: event.method,
      path: event.path,
      roles: userinfo?.roles,
    })
  ) {
    return forbiddenResponse(event, '当前账号没有该管理接口的访问权限');
  }

  return undefined;
});
