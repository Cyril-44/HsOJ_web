/**
 * 域（Domain）抽象的统一类型。
 *
 * 全域（global）与团队（team）在底层均为一个 Domain：题目、比赛、讨论、
 * 博客等列表组件只感知 `domainId`，不感知自己运行在全域还是团队页。
 * 全局根域沿用后端约定：以零 UUID（或字面量 `0`）寻址。
 */

/** 全局根域的 domainId（openapi.yaml `DomainId` 参数：零 UUID 或字面量 `0`）。 */
export const GLOBAL_DOMAIN_ID = '0'

/**
 * 三种域作用域（产品规则）：
 * - global：根域。主题库中默认创建的对象归属根域（零 UUID / `0`）；
 * - team：团队域。团队页创建的对象归属对应团队；
 * - personal：个人域。个人创作（题目/比赛/博客）归属作者的个人域，
 *   讨论不允许在个人域创建。
 */
export type DomainKind = 'global' | 'team' | 'personal'

/**
 * 域内角色等级。团队侧：owner > super_admin > admin > member > guest。
 * 站点账号角色（User.role: user/moderator/admin）在全局域分别映射为
 * member / admin / super_admin。
 */
export type DomainRole = 'owner' | 'super_admin' | 'admin' | 'member' | 'guest'

/**
 * 权限目录，与 openapi.yaml `PermissionCode` 枚举一一对应。
 * 位图在后端 iam.permissions 中分配，前端只维护字符串码。
 */
export type PermissionCode =
  | 'problem.view'
  | 'problem.edit'
  | 'problem.manage'
  | 'problem.create'
  | 'contest.view'
  | 'contest.create'
  | 'contest.participate'
  | 'discussion.view'
  | 'discussion.create'
  | 'discussion.reply'
  | 'discussion.moderate'
  | 'blog.view'
  | 'blog.create'
  | 'blog.comment'
  | 'blog.moderate'
  | 'submission.create'
  | 'team.join'
  | 'domain.manage'

export const PERMISSION_CODES: readonly PermissionCode[] = [
  'problem.view',
  'problem.edit',
  'problem.manage',
  'problem.create',
  'contest.view',
  'contest.create',
  'contest.participate',
  'discussion.view',
  'discussion.create',
  'discussion.reply',
  'discussion.moderate',
  'blog.view',
  'blog.create',
  'blog.comment',
  'blog.moderate',
  'submission.create',
  'team.join',
  'domain.manage',
]

/** 一次权限判定的结果：是否放行，以及放行/拒绝来自角色基线还是个人覆盖。 */
export type PermissionVerdict = {
  code: PermissionCode
  granted: boolean
  source: 'role' | 'override' | 'anonymous'
}

/** 域的基本档案（全局域为静态站点信息，团队域来自 DomainProfile）。 */
export type HomeCountdown = {
  id: string
  name: string
  /** Calendar date YYYY-MM-DD, interpreted on the viewer's local calendar. */
  date: string
}

export type DomainProfile = {
  id: string
  kind: DomainKind
  name: string
  slug?: string
  /** 团队签名 / 一句话简介。 */
  description?: string
  countdowns?: HomeCountdown[]
  /** 团队图标 URL；空则前端用首字母占位。 */
  iconUrl?: string
  isPublic?: boolean
  joinType?: 'open' | 'invite' | 'closed'
  ownerId?: string | null
  createdAt?: string
  memberCount?: number
  isMember?: boolean
  isOwner?: boolean
}

/** 当前用户在某个域内的身份：角色 + allow/deny 个人覆盖位图。 */
export type DomainMembership = {
  domainId: string
  userId: string
  role: DomainRole
  /** 强制启用（override ON）。 */
  allowPermissions: PermissionCode[]
  /** 强制停用（override OFF）。deny 永远优先于 allow，与后端语义一致。 */
  denyPermissions: PermissionCode[]
  loadedAt: string
  /** true 表示角色由前端从 /teams 推导（专属 membership 端点尚未上线）。 */
  derived: boolean
}
