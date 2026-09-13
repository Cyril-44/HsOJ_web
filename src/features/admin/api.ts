import { http, unwrapResponse } from '../../shared/api/http'
import type {
  BatchPermissionsRequest,
  BatchPermissionsResult,
  SiteAdminUser,
} from './types'

/** 站点用户目录与管理（openapi /admin/users，平台管理员 + v2 验证码）。 */
export const siteAdminApi = {
  users: (query: { q?: string; role?: 'user' | 'moderator' | 'admin'; active?: boolean } = {}, recaptchaV2Token: string) =>
    unwrapResponse<{ items: SiteAdminUser[] }>(
      http.get('/admin/users', {
        params: query,
        headers: { 'X-Recaptcha-Token': recaptchaV2Token },
      }),
    ),

  /** 每次只能改 role 或 isActive 之一；封禁立即踢下线；不能改自己。 */
  patchUser: (
    userId: string,
    payload: { role?: 'user' | 'moderator' | 'admin'; isActive?: boolean; reason: string },
    recaptchaV2Token: string,
  ) =>
    unwrapResponse<SiteAdminUser>(
      http.patch(`/admin/users/${userId}`, payload, {
        headers: { 'X-Recaptcha-Token': recaptchaV2Token },
      }),
    ),
}

export const adminApi = {
  /**
   * 批量应用用户级权限覆盖（openapi：
   * `POST /domains/{domainId}/admin/users/batch-permissions`）。
   *
   * - v2 Checkbox 人机验证：token 由调用方显式传入请求头
   *   （openapi x-hsoj-recaptcha: v2_checkbox）；
   * - 后端按条目做事务校验与 rank 检查：Admin 不能管理 SuperAdmin/Owner，
   *   提升为 Admin 及以上需要 SuperAdmin，违反时整批拒绝并在
   *   error.details 中列出 userId。
   */
  batchUpdatePermissions: (
    domainId: string,
    payload: BatchPermissionsRequest,
    recaptchaV2Token: string,
  ) =>
    unwrapResponse<BatchPermissionsResult>(
      http.post(
        `/domains/${domainId}/admin/users/batch-permissions`,
        payload,
        { headers: { 'X-Recaptcha-Token': recaptchaV2Token } },
      ),
    ),
}
