import type { PermissionRole, PermissionCode, WorkspaceKind } from './types'

/** 角色等级数值，仅用于比较（高等级管理低等级）。 */
export const ROLE_LEVEL: Record<PermissionRole, number> = {
  guest: 0,
  member: 10,
  admin: 20,
  super_admin: 30,
  owner: 40,
}

export const PERMISSION_ROLES: readonly PermissionRole[] = [
  'owner',
  'super_admin',
  'admin',
  'member',
  'guest',
]

export function roleLevel(role: PermissionRole): number {
  return ROLE_LEVEL[role]
}

/**
 * 各域种类允许创建的对象（产品规则）：题目、比赛、讨论、博客在根域与
 * 团队域均可创建；个人域不允许讨论。
 */
export const WORKSPACE_CREATABLE_OBJECTS: Record<
  WorkspaceKind,
  readonly PermissionCode[]
> = {
  site: [
    'problem.create',
    'contest.create',
    'discussion.create',
    'blog.create',
  ],
  team: [
    'problem.create',
    'contest.create',
    'discussion.create',
    'blog.create',
  ],
}

/** 域种类 + 权限位是否允许创建该对象（讨论在个人域一律禁止）。 */
export function canCreateInWorkspace(
  kind: WorkspaceKind,
  code: PermissionCode,
): boolean {
  return WORKSPACE_CREATABLE_OBJECTS[kind].includes(code)
}

/** 当前用户是否可以管理目标角色（严格高于目标才可管理）。 */
export function outranks(actor: PermissionRole, target: PermissionRole): boolean {
  return ROLE_LEVEL[actor] > ROLE_LEVEL[target]
}

/** 可管理域内成员权限的最低角色（与后端 batch-permissions 的 rank 校验对齐）。 */
export const MIN_ROLE_FOR_PERMISSION_MANAGEMENT: PermissionRole = 'admin'

/**
 * 角色默认权限基线（继承来源）。目录与后端 iam.permissions 一致；
 * 未列出的权限一律拒绝。管理员后台的「重置为默认权限」即回到此基线。
 */
export const ROLE_DEFAULT_PERMISSIONS: Record<
  PermissionRole,
  readonly PermissionCode[]
> = {
  owner: [
    'problem.create',
    'contest.create',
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
    'team.manage',
  ],
  super_admin: [
    'problem.create',
    'contest.create',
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
    'team.manage',
  ],
  admin: [
    'problem.create',
    'contest.create',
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
    codes: ['problem.create'],
  },
  {
    key: 'contest',
    labelKey: 'permissions.group.contest',
    codes: ['contest.create'],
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
    codes: ['submission.create', 'team.join', 'team.manage'],
  },
]

export function roleLabelKey(role: PermissionRole): string {
  return `role.${role}`
}

/**
 * 权限码 → i18n 词条 key。权限码本身含点号（problem.view），而 vue-i18n
 * 把点当路径分隔符，因此词条 key 用连字符（permissions.code.problem-view）。
 */
export function permissionCodeLabelKey(code: string): string {
  return `permissions.code.${code.replace(/\./g, '-')}`
}
