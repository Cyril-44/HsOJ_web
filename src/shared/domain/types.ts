/** Roles used by the shared permission matrix; site and team APIs remain separate. */
export type PermissionRole = 'owner' | 'super_admin' | 'admin' | 'member' | 'guest'
export type WorkspaceKind = 'site' | 'team'

/**
 * 权限目录，与 openapi.yaml `PermissionCode` 枚举一一对应。
 * 位图在后端 internal/domain 中分配，前端只维护字符串码。
 */
export type PermissionCode =
  | 'problem.manage_all'
  | 'contest.manage_all'
  | 'problem.create'
  | 'contest.create'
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
  | 'team.manage'

export const PERMISSION_CODES: readonly PermissionCode[] = [
  'problem.manage_all',
  'contest.manage_all',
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
]

/** 一次权限判定的结果：是否放行，以及放行/拒绝来自角色基线还是个人覆盖。 */
export type PermissionVerdict = {
  code: PermissionCode
  granted: boolean
  source: 'role' | 'override' | 'anonymous'
}
