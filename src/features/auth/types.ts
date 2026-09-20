import type { Locale } from '../../shared/i18n/types'

export type UserRole = 'user' | 'moderator' | 'admin'
export type ProfileVisibility = 'public' | 'registered' | 'private'

export type User = {
  id: string
  email: string
  displayName: string
  preferredLocale: Locale
  role: UserRole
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
  profileVisibility: ProfileVisibility
  updatedAt: string
}

/** 用户目录条目（GET /users，designed）：公开只读的最小字段集。 */
export type PublicUserSummary = {
  id: string
  displayName: string
  signature?: string
  role?: UserRole
  createdAt?: string
}

export type ProfileUpdate = Partial<
  Pick<
    PublicProfile,
    'displayName' | 'bio' | 'signature' | 'avatarUrl' | 'profileVisibility'
  >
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
