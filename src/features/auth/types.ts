import type { Locale } from '../../shared/i18n/types'

export type UserRole = 'user' | 'moderator' | 'admin'

export type User = {
  id: string
  email: string
  displayName: string
  preferredLocale: Locale
  role: UserRole
  isSiteOwner?: boolean
  tags?: string[]
  /** Effective platform capabilities, returned by GET /auth/me. */
  adminPermissions?: import('../admin/capabilities').AdminCapability[]
  allowPermissions?: import('../../shared/domain/types').PermissionCode[]
  denyPermissions?: import('../../shared/domain/types').PermissionCode[]
  siteAllowPermissions?: import('../../shared/domain/types').PermissionCode[]
  siteDenyPermissions?: import('../../shared/domain/types').PermissionCode[]
  defaultCodeOpen: boolean
  /** 账号是否启用（封禁为 false，登录/刷新会话立即失效）。 */
  isActive?: boolean
}

export type AuthResponse = {
  user: User
  accessToken: string
}

export type RegisterRequest = {
  email: string
  password: string
  displayName: string
}

export type LoginRequest = {
  email: string
  password: string
}

export type PublicProfile = {
  userId: string
  displayName: string
  bio: string
  signature: string
  avatarUrl: string
  role?: UserRole
  tags?: string[]
  updatedAt: string
}

/** 用户目录条目（GET /users，designed）：公开只读的最小字段集。 */
export type PublicUserSummary = {
  id: string
  displayName: string
  signature?: string
  role?: UserRole
  tags?: string[]
  isActive: boolean
  createdAt?: string
}

export type ProfileUpdate = Partial<
  Pick<PublicProfile, 'displayName' | 'bio' | 'signature' | 'avatarUrl'>
> & {
  reason?: string
}

export type ProfileRevision = {
  id: string
  revisionNo: number
  profile: PublicProfile
  changedBy: string
  reason?: string
  createdAt: string
}

export type PrivilegedReason = {
  reason: string
}

export type PreferencesUpdate = {
  preferredLocale?: Locale
  defaultCodeOpen?: boolean
  reason?: string
}

export type PreferencesRevision = {
  id: string
  revisionNo: number
  preferences: Pick<User, 'preferredLocale' | 'defaultCodeOpen'>
  changedBy: string
  reason?: string
  createdAt: string
}

export type EmailChangeRequest = {
  currentPassword: string
  newEmail: string
}

export type PasswordChangeRequest = {
  currentPassword: string
  newPassword: string
}

export type PasswordChangeResponse = {
  accessToken: string
  passwordChanged: boolean
}
