import type { ProblemDetail } from './types'
type PermissionProblem = Pick<ProblemDetail, 'ownerId' | 'permissions'> &
  Partial<Pick<ProblemDetail, 'grants'>>

/**
 * 当前用户能否编辑/管理该题目：出题人、平台管理员，或持有未过期的
 * 用户级 edit 授权（与后端 canLocked(PermissionEdit) 对齐的前端
 * 近似——真权限仍由后端裁决，这里只控制按钮显隐与前置提示）。
 */
export function canManageProblem(
  problem: PermissionProblem | null | undefined,
  user: { id: string; role: string } | null | undefined,
): boolean {
  if (!problem || !user) return false
  if (problem.permissions) return problem.permissions.edit
  if (user.role === 'admin') return true
  if (problem.ownerId === user.id) return true
  const now = Date.now()
  return (problem.grants ?? []).some(
    (grant) =>
      grant.subjectKind === 'user' &&
      grant.subjectId === user.id &&
      grant.effect === 'allow' &&
      grant.permission === 'edit' &&
      (!grant.expiresAt || new Date(grant.expiresAt).getTime() > now),
  )
}

export function canAssignProblemPermissions(
  problem: PermissionProblem | null | undefined,
  user: { id: string; role: string } | null | undefined,
): boolean {
  if (!problem || !user) return false
  return (
    problem.permissions?.assignPermissions ??
    (problem.ownerId === user.id || user.role === 'admin')
  )
}
