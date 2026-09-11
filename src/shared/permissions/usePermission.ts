import { computed } from 'vue'
import { useTeamStore } from '../../features/team/stores/team'
import type { Permission, UserRole } from '../types'

/**
 * @deprecated 旧的静态角色权限表。新代码请使用 `shared/domain` 的
 * useDomain().can() / v-permission / PermissionGuard：它们同时校验域内
 * 角色等级与个人 allow/deny 覆盖。保留此文件仅为兼容 mock 演示。
 */
const permissions: Record<UserRole, Permission[]> = {
  owner: ['team.read', 'team.manage', 'problem.edit', 'contest.manage', 'drive.write'],
  admin: ['team.read', 'team.manage', 'problem.edit', 'contest.manage', 'drive.write'],
  editor: ['team.read', 'problem.edit', 'drive.write'],
  member: ['team.read', 'drive.write'],
  viewer: ['team.read'],
}

export function usePermission() {
  const team = useTeamStore()
  const role = computed(() => team.currentRole ?? 'viewer')
  return { can: (permission: Permission) => permissions[role.value].includes(permission) }
}
