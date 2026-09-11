import type {
  DomainKind,
  DomainRole,
  PermissionCode,
} from './types'

/** 角色等级数值，仅用于比较（高等级管理低等级）。 */
export const ROLE_LEVEL: Record<DomainRole, number> = {
  guest: 0,
  member: 10,
  admin: 20,
  super_admin: 30,
  owner: 40,
}

export const DOMAIN_ROLES: readonly DomainRole[] = [
  'owner',
  'super_admin',
  'admin',
  'member',
  'guest',
]

export function roleLevel(role: DomainRole): number {
  return ROLE_LEVEL[role]
}

/**
 * 各域种类允许创建的对象（产品规则）：题目、比赛、讨论、博客在根域与
 * 团队域均可创建；个人域不允许讨论。
 */
export const DOMAIN_CREATABLE_OBJECTS: Record<
  DomainKind,
  readonly PermissionCode[]
> = {
  global: ['problem.create', 'contest.create', 'discussion.create', 'blog.create'],
  team: ['problem.create', 'contest.create', 'discussion.create', 'blog.create'],
  personal: ['problem.create', 'contest.create', 'blog.create'],
}

/** 域种类 + 权限位是否允许创建该对象（讨论在个人域一律禁止）。 */
export function canCreateInDomainKind(
  kind: DomainKind,
  code: PermissionCode,
): boolean {
  return DOMAIN_CREATABLE_OBJECTS[kind].includes(code)
}

export function domainKindLabelKey(kind: DomainKind): string {
  return `domain.${kind}`
}

/** 当前用户是否可以管理目标角色（严格高于目标才可管理）。 */
export function outranks(actor: DomainRole, target: DomainRole): boolean {
  return ROLE_LEVEL[actor] > ROLE_LEVEL[target]
}

/** 可管理域内成员权限的最低角色（与后端 batch-permissions 的 rank 校验对齐）。 */
export const MIN_ROLE_FOR_PERMISSION_MANAGEMENT: DomainRole = 'admin'

/**
 * 角色默认权限基线（继承来源）。目录与后端 iam.permissions 一致；
 * 未列出的权限一律拒绝。管理员后台的「重置为默认权限」即回到此基线。
 */
export const ROLE_DEFAULT_PERMISSIONS: Record<DomainRole, readonly PermissionCode[]> = {
  owner: [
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
  ],
  super_admin: [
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
  ],
  admin: [
    'problem.view',
    'problem.edit',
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
  ],
  member: [
    'problem.view',
    'contest.view',
    'contest.participate',
    'discussion.view',
    'discussion.create',
    'discussion.reply',
    'blog.view',
    'blog.create',
    'blog.comment',
    'submission.create',
    'team.join',
  ],
  guest: [],
}

/** 站点账号角色 → 全局域内的域角色。 */
export function siteRoleToDomainRole(role: string): DomainRole {
  if (role === 'admin') return 'super_admin'
  if (role === 'moderator') return 'admin'
  return 'member'
}

/**
 * 管理后台权限分组的展示目录。后端只认 PermissionCode 位图，
 * 分组是纯前端展示概念（题目/比赛/讨论/博客/其他）。
 */
export type PermissionGroup = {
  key: 'problem' | 'contest' | 'discussion' | 'blog' | 'other'
  labelKey: string
  codes: readonly PermissionCode[]
}

export const PERMISSION_GROUPS: readonly PermissionGroup[] = [
  {
    key: 'problem',
    labelKey: 'permissions.group.problem',
    codes: ['problem.view', 'problem.create', 'problem.edit', 'problem.manage'],
  },
  {
    key: 'contest',
    labelKey: 'permissions.group.contest',
    codes: ['contest.view', 'contest.create', 'contest.participate'],
  },
  {
    key: 'discussion',
    labelKey: 'permissions.group.discussion',
    codes: [
      'discussion.view',
      'discussion.create',
      'discussion.reply',
      'discussion.moderate',
    ],
  },
  {
    key: 'blog',
    labelKey: 'permissions.group.blog',
    codes: ['blog.view', 'blog.create', 'blog.comment', 'blog.moderate'],
  },
  {
    key: 'other',
    labelKey: 'permissions.group.other',
    codes: ['submission.create', 'team.join', 'domain.manage'],
  },
]

export function roleLabelKey(role: DomainRole): string {
  return `role.${role}`
}

/**
 * 权限码 → i18n 词条 key。权限码本身含点号（problem.view），而 vue-i18n
 * 把点当路径分隔符，因此词条 key 用连字符（permissions.code.problem-view）。
 */
export function permissionCodeLabelKey(code: string): string {
  return `permissions.code.${code.replace(/\./g, '-')}`
}
