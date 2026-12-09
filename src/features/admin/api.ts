import { http, unwrapResponse } from '../../shared/api/http'
import type {
  LogFilters,
  AuditEvent,
  BatchPermissionsRequest,
  BatchPermissionsResult,
  PermissionTarget,
  SiteAdminUser,
  LLMConfig,
  LoginSettingsRevision,
  FileImportDomainsRevision,
  AdminLogSettings,
  AdminJudgeWorkersResponse,
  AdminJudgeQueueStatus,
  AdminJudgeQueuePage,
  AdminJudgeTermination,
  AdminJudgeWorkerFreeze,
  AdminJudgeQueuePriority,
} from './types'

export const adminLogApi = {
  events: (query: LogFilters & { page?: number; pageSize?: number }) =>
    unwrapResponse<{
      items: AuditEvent[]
      total: number
      page: number
      pageSize: number
      catalog: import('./types').AdminOperationCatalogItem[]
    }>(http.get('/admin/logs', { params: query })),
}

export const adminLogSettingsApi = {
  get: () => unwrapResponse<AdminLogSettings>(http.get('/admin/logs/settings')),
  update: (catalog: AdminLogSettings['catalog'], enabled: Record<string, boolean>, revisionNo: number) =>
    unwrapResponse<AdminLogSettings>(
      http.put('/admin/logs/settings', {
        catalog,
        enabled,
        revisionNo,
      }),
    ),
}

/** 站点用户目录与管理（openapi /admin/users，平台管理员 + 静默 v3 验证）。 */
export const siteAdminApi = {
  setPassword: (userId: string, newPassword: string, reason: string) =>
    unwrapResponse<{ passwordChanged: boolean }>(
      http.patch(`/admin/users/${userId}/password`, { newPassword, reason }),
    ),
  setUserTags: (userId: string, tags: string[], reason: string) =>
    unwrapResponse<{ userId: string; tags: string[] }>(
      http.put(`/admin/users/${userId}/tags`, { tags, reason }),
    ),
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
      role?: 'user' | 'moderator'
      isActive?: boolean
      reason: string
    },
  ) =>
    unwrapResponse<SiteAdminUser>(
      http.patch(`/admin/users/${userId}`, payload),
    ),
}

export const adminApi = {
  /** Team and site overrides use their separate access endpoints. */
  batchUpdatePermissions: (
    target: PermissionTarget,
    payload: BatchPermissionsRequest,
  ) =>
    unwrapResponse<BatchPermissionsResult>(
      http.post(
        target.kind === 'team'
          ? `/teams/${target.teamId}/members/permissions`
          : '/admin/users/permissions',
        payload,
      ),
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
}

export const recaptchaAdminApi = {
  get: () =>
    unwrapResponse<import('../../shared/domain/recaptcha-settings').RecaptchaSettings>(http.get('/admin/recaptcha')),
  update: (
    enabled: Record<string, boolean>,
    baseRevisionNo: number,
    reason: string,
  ) =>
    unwrapResponse<
      import('../../shared/domain/recaptcha-settings').RecaptchaRevision
    >(http.put('/admin/recaptcha', { enabled, baseRevisionNo, reason })),
}

export const fileImportDomainsAdminApi = {
  get: () =>
    unwrapResponse<FileImportDomainsRevision>(http.get('/admin/file-import-domains')),
  update: (domains: string[], baseRevisionNo: number, reason: string) =>
    unwrapResponse<FileImportDomainsRevision>(http.put('/admin/file-import-domains', { domains, baseRevisionNo, reason })),
}

/** 管理员判题运行状态与队列控制（仅 active 平台管理员，openapi /admin/judge/*）。 */
export const judgeAdminApi = {
  workers: (signal?: AbortSignal) =>
    unwrapResponse<AdminJudgeWorkersResponse>(
      http.get('/admin/judge/workers', { signal }),
    ),
  queue: (
    params: {
      page?: number
      pageSize?: number
      status?: AdminJudgeQueueStatus | ''
    } = {},
    signal?: AbortSignal,
  ) =>
    unwrapResponse<AdminJudgeQueuePage>(
      http.get('/admin/judge/queue', {
        params: {
          ...(params.page ? { page: params.page } : {}),
          ...(params.pageSize ? { pageSize: params.pageSize } : {}),
          ...(params.status ? { status: params.status } : {}),
        },
        signal,
      }),
    ),
  terminate: (jobId: string, reason: string, idempotencyKey: string) =>
    unwrapResponse<AdminJudgeTermination>(
      http.post(
        `/admin/judge/queue/${encodeURIComponent(jobId)}/terminate`,
        { reason },
        {
          headers: {
            'Idempotency-Key': idempotencyKey,
          },
        },
      ),
    ),
  freezeWorker: (workerId: string, frozen: boolean, reason: string) =>
    unwrapResponse<AdminJudgeWorkerFreeze>(
      http.patch(`/admin/judge/workers/${encodeURIComponent(workerId)}/freeze`, { frozen, reason }),
    ),
  setPriority: (jobId: string, priority: number, reason: string) =>
    unwrapResponse<AdminJudgeQueuePriority>(
      http.patch(`/admin/judge/queue/${encodeURIComponent(jobId)}/priority`, { priority, reason }),
    ),
}
