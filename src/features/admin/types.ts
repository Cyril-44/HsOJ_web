import type { PermissionCode } from '../../shared/domain/types'

/** 与 openapi.yaml BatchPermissionsRequest / BatchPermissionUpdate 对齐。 */
export type BatchPermissionUpdate = {
  userId: string
  allow?: PermissionCode[]
  deny?: PermissionCode[]
  clear?: PermissionCode[]
}

export type BatchPermissionsRequest = {
  /** 覆盖作用域：仅本域或全站。 */
  scope?: 'domain' | 'global'
  updates: BatchPermissionUpdate[]
  reason: string
}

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
  /** Permissions granted by the role after clearing domain overrides. */
  defaultPermissions?: PermissionCode[]
  isActive?: boolean
}

/** 站点用户目录（openapi AdminUser，/admin/users）。 */
export type SiteAdminUser = {
  defaultPermissions?: PermissionCode[]
  allowPermissions?: PermissionCode[]
  denyPermissions?: PermissionCode[]
  id: string
  email: string
  displayName: string
  role: 'user' | 'moderator' | 'admin'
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
  source: string
  action: string
  actorId: string
  targetType?: string
  targetId?: string
  summary: string
  reason?: string
  detail?: Record<string, unknown> & {
    ip?: string
    flow?: string
    rotation?: string
  }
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

export type LogActionOption = { source: string; action: string }
export type LogFilters = {
  sources?: string
  actions?: string
  groups?: string
  actorIds?: string
  from?: string
  to?: string
}

export type AdminOperation = {
  sources: string[]
  id: string
  actorId: string
  action: string
  reason: string
  occurredAt: string
  rows: number
  restorable: boolean
}
