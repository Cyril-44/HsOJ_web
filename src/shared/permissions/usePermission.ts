import { computed } from 'vue'
import { useTeamStore } from '../../features/team/stores/team'
import type { Permission, UserRole } from '../types'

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
