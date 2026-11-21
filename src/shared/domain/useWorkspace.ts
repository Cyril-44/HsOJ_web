import { computed, watch, type ComputedRef } from 'vue'
import { useRoute } from 'vue-router'
import { useAuthStore } from '../../features/auth/stores/auth'
import { checkPermissions, mergePermissionOverrides, resolvePermission, type PermissionOverrides } from './permission'
import { useTeamStore } from './stores/team'
import type { PermissionRole, PermissionCode, PermissionVerdict } from './types'
import type { TeamProfile } from '../../features/team/types'

export type WorkspaceRole = PermissionRole

export type UseWorkspaceReturn = {
  teamId: ComputedRef<string | undefined>
  isTeamWorkspace: ComputedRef<boolean>
  isPersonalWorkspace: ComputedRef<boolean>
  profile: ComputedRef<TeamProfile | undefined>
  membership: ComputedRef<ReturnType<ReturnType<typeof useTeamStore>['membershipOf']>>
  teamRole: ComputedRef<WorkspaceRole>
  siteRole: ComputedRef<'user' | 'moderator' | 'admin'>
  isAuthenticated: ComputedRef<boolean>
  can: (code: PermissionCode) => boolean
  verdict: (code: PermissionCode) => PermissionVerdict
  workspacePath: (path: string) => string
}

/** Explicit site/team context. Personal URLs filter the current user's content. */
export function useWorkspace(): UseWorkspaceReturn {
  const route = useRoute()
  const auth = useAuthStore()
  const teams = useTeamStore()
  const teamId = computed(() => {
    const value = route.params.teamUuid
    return typeof value === 'string' && value.length ? value : undefined
  })
  const isTeamWorkspace = computed(() => !!teamId.value)
  const isPersonalWorkspace = computed(() => route.meta.personalWorkspace === true)
  const isAuthenticated = computed(() => auth.isAuthenticated)
  const siteRole = computed<'user' | 'moderator' | 'admin'>(() => {
    const role = auth.user?.role
    return role === 'admin' || role === 'moderator' ? role : 'user'
  })

  watch(teamId, (id) => {
    if (id) {
      void teams.ensureProfile(id)
      if (auth.user?.id) void teams.ensureMembership(id, auth.user.id)
    }
  }, { immediate: true })
  watch(() => auth.user?.id, (id) => {
    if (teamId.value && id) void teams.ensureMembership(teamId.value, id)
  })

  const profile = computed(() => teamId.value ? teams.profileOf(teamId.value) : undefined)
  const membership = computed(() => teams.membershipOf(teamId.value ?? '', auth.user?.id))
  const teamRole = computed<WorkspaceRole>(() => membership.value?.role ?? 'guest')

  function can(code: PermissionCode): boolean {
    const overrides: PermissionOverrides = teamId.value
      ? mergePermissionOverrides(
          { allow: auth.user?.allowPermissions, deny: auth.user?.denyPermissions },
          { allow: membership.value?.allowPermissions, deny: membership.value?.denyPermissions },
        )
      : {
          allow: auth.user?.siteAllowPermissions,
          deny: auth.user?.siteDenyPermissions,
        }
    const role: PermissionRole = teamId.value
      ? teamRole.value
      : siteRole.value === 'admin'
        ? 'super_admin'
        : siteRole.value === 'moderator' ? 'admin' : (isAuthenticated.value ? 'member' : 'guest')
    return checkPermissions([code], role, overrides, { isAuthenticated: isAuthenticated.value })
  }

  function verdict(code: PermissionCode): PermissionVerdict {
    const role: PermissionRole = teamId.value
      ? teamRole.value
      : siteRole.value === 'admin'
        ? 'super_admin'
        : siteRole.value === 'moderator'
          ? 'admin'
          : isAuthenticated.value ? 'member' : 'guest'
    const overrides: PermissionOverrides = teamId.value
      ? mergePermissionOverrides(
          { allow: auth.user?.allowPermissions, deny: auth.user?.denyPermissions },
          { allow: membership.value?.allowPermissions, deny: membership.value?.denyPermissions },
        )
      : {
          allow: auth.user?.siteAllowPermissions,
          deny: auth.user?.siteDenyPermissions,
        }
    return resolvePermission(code, role, overrides, { isAuthenticated: isAuthenticated.value })
  }

  const base = computed(() => teamId.value
    ? `/team/${teamId.value}`
    : isPersonalWorkspace.value ? '/personal' : '')
  function workspacePath(path: string) {
    const suffix = path.startsWith('/') ? path : `/${path}`
    return `${base.value}${suffix}`
  }

  return { teamId, isTeamWorkspace, isPersonalWorkspace, profile, membership, teamRole, siteRole, isAuthenticated, can, verdict, workspacePath }
}
