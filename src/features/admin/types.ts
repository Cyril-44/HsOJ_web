import type { PermissionCode } from '../../shared/domain/types'
import type { AdminCapability } from './capabilities'
export type PermissionOverrideCode = PermissionCode | AdminCapability

/** 与 openapi.yaml BatchPermissionsRequest / BatchPermissionUpdate 对齐。 */
export type BatchPermissionUpdate = {
  userId: string
  allow?: PermissionOverrideCode[]
  deny?: PermissionOverrideCode[]
  clear?: PermissionOverrideCode[]
}

export type BatchPermissionsRequest = {
  updates: BatchPermissionUpdate[]
  reason: string
}

export type PermissionTarget =
  { kind: 'team'; teamId: string } | { kind: 'site' }

export type UserPermissionOverride = {
  userId: string
  allowPermissions: PermissionCode[]
  denyPermissions: PermissionCode[]
}

export type BatchPermissionsResult = {
  items: UserPermissionOverride[]
}

/** 后台用户面板的行视图模型（由页面层按域拼装后传入组件）。 */
export type AdminUserRow = {
  userId: string
  displayName: string
  email?: string
  role: 'owner' | 'super_admin' | 'admin' | 'member' | 'guest'
  /** 注册/加入时间（注册时间筛选用）。 */
  joinedAt?: string
  allowPermissions: PermissionCode[]
  denyPermissions: PermissionCode[]
  adminPermissions?: AdminCapability[]
  adminDenyPermissions?: AdminCapability[]
  /** Permissions granted by the role after clearing domain overrides. */
  defaultPermissions?: PermissionCode[]
  isActive?: boolean
  siteRole?: SiteAdminUser['role']
  tags?: string[]
}

/** 站点用户目录（openapi AdminUser，/admin/users）。 */
export type SiteAdminUser = {
  defaultPermissions?: PermissionCode[]
  allowPermissions?: string[]
  denyPermissions?: string[]
  adminPermissions?: AdminCapability[]
  id: string
  email: string
  displayName: string
  role: 'user' | 'moderator' | 'admin'
  tags?: string[]
  isActive: boolean
  createdAt: string
}

/** LLM 翻译服务配置（openapi LLMConfig；GET 返回脱敏 apiKey）。 */
export type LLMConfig = {
  provider: string
  baseUrl: string
  model: string
  apiKey: string
}

export type LoginSettingsRevision = {
  registrationEnabled: boolean
  id: string
  revisionNo: number
  persistenceDays: number
  changedBy: string
  reason: string
  createdAt: string
}

export type FileImportDomainsRevision = {
  revisionNo: number
  domains: string[]
  changedBy: string
  reason: string
  createdAt: string
}

export type AuditEvent = {
  id: string
  operationId: string
  type: string
  detail?: Record<string, unknown> & {
    method?: string
    path?: string
    outcome?: string
    reason?: string
    ip?: string
  }
  actorId?: string
  statusCode?: number
  requestId?: string
  ipLocation?:
    | {
        kind: 'location'
        country?: string
        countryCode?: string
        region?: string
        city?: string
        isp?: string
      }
    | { kind: 'private' | 'unknown' }
  occurredAt: string
}

export type LogFilters = {
  operationIds?: string
  actorIds?: string
  statusCodes?: string
  from?: string
  to?: string
}

export type AdminOperationCatalogItem = {
  operationId: string
  method: string
  path: string
  family: string
  captcha?: {
    version: number
    action: string
    defaultEnabled: boolean
    availability?: string
  } | null
}

export type AdminLogSettings = {
  catalog: AdminOperationCatalogItem[]
  enabled: Record<string, boolean>
  revisionNo: number
}

export type AdminJudgeWorker = {
  id: string
  hostname: string
  consumer: string
  cpus: number[]
  concurrency: number
  logicalCpuCount: number
  cpuModel?: string
  hostMemoryBytes?: number
  jobMemoryLimitBytes: number
  workerMemoryLimitBytes?: number
  sandbox: string
  startedAt: string
  lastSeenAt: string
  frozen: boolean
}

export type AdminJudgeWorkersResponse = {
  items: AdminJudgeWorker[]
  asOf: string
}

export type AdminJudgeQueueStatus = 'queued' | 'running'

export type AdminJudgeQueueItem = {
  jobId: string
  submissionId: string
  revisionId: string
  status: AdminJudgeQueueStatus
  priority: number
  problemSlug: string
  problemTitle: string
  language: string
  createdAt: string
  publishedAt?: string | null
  contestId?: string | null
  batchId?: string | null
  progress?: {
    phase?: 'compiling' | 'judging' | 'finished' | string
    completed?: number
    total?: number
    version?: string
  } | null
}

export type AdminJudgeQueuePage = {
  items: AdminJudgeQueueItem[]
  total: number
  page: number
  pageSize: number
  queued: number
  running: number
}

export type AdminJudgeTermination = {
  jobId: string
  submissionId: string
  revisionId: string
  status: 'failed'
  verdictCode: 'system_error'
  message: 'terminated by admin' | string
  finishedAt: string
}

export type AdminJudgeWorkerFreeze = { id: string; frozen: boolean }
export type AdminJudgeQueuePriority = { jobId: string; priority: number }
