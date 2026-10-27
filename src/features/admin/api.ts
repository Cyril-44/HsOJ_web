import { http, unwrapResponse } from '../../shared/api/http'
import type {
  AdminOperation,
  LogFilters,
  LogActionOption,
  AuditEvent,
  BatchPermissionsRequest,
  BatchPermissionsResult,
  SiteAdminUser,
  LLMConfig,
  LoginSettingsRevision,
} from './types'

export const adminLogApi = {
  events: (query: LogFilters & { page?: number; pageSize?: number }) =>
    unwrapResponse<{
      items: AuditEvent[]
      total: number
      availableSources: string[]
      availableActions: LogActionOption[]
    }>(http.get('/admin/logs', { params: query })),
  operations: (query: LogFilters & { page: number; pageSize: number }) =>
    unwrapResponse<{
      items: AdminOperation[]
      total: number
      availableSources: string[]
      availableActions: LogActionOption[]
    }>(http.get('/admin/operations', { params: query })),
  rollback: (id: string, reason: string) =>
    unwrapResponse(http.post(`/admin/operations/${id}/rollback`, { reason })),
}

/** 站点用户目录与管理（openapi /admin/users，平台管理员 + 静默 v3 验证）。 */
export const siteAdminApi = {
  users: (
    query: {
      q?: string
      role?: 'user' | 'moderator' | 'admin'
      active?: boolean
      page?: number
      pageSize?: number
    } = {},
    signal?: AbortSignal,
  ) =>
    unwrapResponse<{
      items: SiteAdminUser[]
      total: number
      page: number
      pageSize: number
    }>(
      http.get('/admin/users', {
        params: query,
        signal,
      }),
    ),

  /** 每次只能改 role 或 isActive 之一；封禁立即踢下线；不能改自己。 */
  patchUser: (
    userId: string,
    payload: {
      role?: 'user' | 'moderator' | 'admin'
      isActive?: boolean
      reason: string
    },
  ) =>
    unwrapResponse<SiteAdminUser>(
      http.patch(`/admin/users/${userId}`, payload),
    ),
}

export const adminApi = {
  /**
   * 批量应用用户级权限覆盖（openapi：
   * `POST /domains/{domainId}/admin/users/batch-permissions`）。
   *
   * - 请求层获取静默 v3 token（action: domain_admin）；
   * - 后端按条目做事务校验与 rank 检查：Admin 不能管理 SuperAdmin/Owner，
   *   提升为 Admin 及以上需要 SuperAdmin，违反时整批拒绝并在
   *   error.details 中列出 userId。
   */
  batchUpdatePermissions: (
    domainId: string,
    payload: BatchPermissionsRequest,
  ) =>
    unwrapResponse<BatchPermissionsResult>(
      http.post(`/domains/${domainId}/admin/users/batch-permissions`, payload),
    ),
}

/** LLM 翻译服务配置（openapi /admin/llm，平台管理员；GET 返回脱敏 apiKey）。 */
export const llmAdminApi = {
  get: () => unwrapResponse<LLMConfig>(http.get('/admin/llm')),
  put: (payload: LLMConfig) =>
    unwrapResponse<LLMConfig>(http.put('/admin/llm', payload)),
}

export const loginSettingsApi = {
  get: () =>
    unwrapResponse<LoginSettingsRevision>(http.get('/admin/auth/settings')),
  update: (
    persistenceDays: number,
    registrationEnabled: boolean,
    expectedRevision: number,
    reason: string,
  ) =>
    unwrapResponse<LoginSettingsRevision>(
      http.patch('/admin/auth/settings', {
        persistenceDays,
        registrationEnabled,
        expectedRevision,
        reason,
      }),
    ),
  history: () =>
    unwrapResponse<{ items: LoginSettingsRevision[] }>(
      http.get('/admin/auth/settings/revisions'),
    ),
  restore: (id: string, expectedRevision: number, reason: string) =>
    unwrapResponse<LoginSettingsRevision>(
      http.post(`/admin/auth/settings/revisions/${id}/restore`, {
        expectedRevision,
        reason,
      }),
    ),
}

export const recaptchaAdminApi = {
  get: () =>
    unwrapResponse<
      import('../../shared/domain/recaptcha-settings').RecaptchaSettings
    >(http.get('/admin/recaptcha')),
  history: () =>
    unwrapResponse<{
      items: import('../../shared/domain/recaptcha-settings').RecaptchaRevision[]
    }>(http.get('/admin/recaptcha/revisions')),
  update: (
    enabled: Record<string, boolean>,
    baseRevisionNo: number,
    reason: string,
  ) =>
    unwrapResponse<
      import('../../shared/domain/recaptcha-settings').RecaptchaRevision
    >(http.put('/admin/recaptcha', { enabled, baseRevisionNo, reason })),
  restore: (id: string, baseRevisionNo: number, reason: string) =>
    unwrapResponse<
      import('../../shared/domain/recaptcha-settings').RecaptchaRevision
    >(
      http.post(`/admin/recaptcha/revisions/${id}/restore`, {
        baseRevisionNo,
        reason,
      }),
    ),
}
