import type { PermissionCode } from '../../shared/domain/types'

/** Team profile returned by the teams API. */
export type TeamProfile = {
  id: string
  slug?: string
  name: string
  /** 团队签名 / 一句话简介。 */
  description?: string
  /** 团队图标；空则前端用首字母占位。 */
  iconUrl?: string
  ownerId?: string | null
  isPublic?: boolean
  joinType?: 'open' | 'invite' | 'closed'
  createdAt?: string
  memberCount?: number
  isMember?: boolean
  isOwner?: boolean
}

export type TeamRole = 'member' | 'admin' | 'super_admin' | 'owner'

/** Team member record returned by the team users endpoint. */
export type TeamMember = {
  allowPermissions?: PermissionCode[]
  denyPermissions?: PermissionCode[]
  /** Present only for viewers allowed to manage member permissions. */
  defaultPermissions?: PermissionCode[]
  userId: string
  role: TeamRole
  displayName?: string
  tags?: string[]
  isActive?: boolean
}

export type TeamListScope = 'all' | 'joined' | 'owned'

export type TeamProfileUpdateRequest = {
  name?: string
  description?: string
  iconUrl?: string
  reason: string
}

export type TeamSettingsUpdateRequest = {
  isPublic?: boolean
  joinType?: 'open' | 'invite' | 'closed'
  reason?: string
}

export type TeamMemberAddRequest = {
  userId: string
  role?: Exclude<TeamRole, 'owner'>
  reason: string
}

export type TeamMemberRemoveRequest = {
  reason: string
  alsoBlacklist?: boolean
}

export type TeamBlacklistRequest = {
  userId: string
  reason: string
}

export type BlacklistEntry = {
  userId: string
  displayName?: string
  reason?: string
  createdBy: string
  createdAt: string
}

export type TeamJoinByUuidRequest = {
  uuid: string
  inviteToken?: string
  message?: string
}
