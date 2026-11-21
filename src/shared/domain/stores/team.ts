import { defineStore } from 'pinia'
import { ref } from 'vue'
import { teamApi } from '../../../features/team/api'
import type { TeamProfile } from '../../../features/team/types'
import type { PermissionCode } from '../types'

export type TeamMembership = {
  teamId: string
  userId: string
  role: 'owner' | 'super_admin' | 'admin' | 'member' | 'guest'
  allowPermissions: PermissionCode[]
  denyPermissions: PermissionCode[]
}

export const useTeamStore = defineStore('teams', () => {
  const profiles = ref<Record<string, TeamProfile>>({})
  const memberships = ref<Record<string, TeamMembership>>({})
  const pendingProfiles = new Set<string>()
  const pendingMemberships = new Set<string>()

  function profileOf(teamId: string): TeamProfile | undefined {
    return profiles.value[teamId]
  }

  function membershipOf(teamId: string, userId?: string): TeamMembership | undefined {
    return userId ? memberships.value[`${teamId}:${userId}`] : undefined
  }

  function applyMembership(membership: TeamMembership) {
    memberships.value[`${membership.teamId}:${membership.userId}`] = membership
  }

  async function ensureProfile(teamId: string) {
    if (profiles.value[teamId] || pendingProfiles.has(teamId)) return profiles.value[teamId]
    pendingProfiles.add(teamId)
    try {
      const profile = await teamApi.profile(teamId)
      profiles.value[teamId] = profile
      return profile
    } catch {
      return undefined
    } finally {
      pendingProfiles.delete(teamId)
    }
  }

  async function ensureMembership(teamId: string, userId?: string) {
    if (!userId) return undefined
    const key = `${teamId}:${userId}`
    if (memberships.value[key] || pendingMemberships.has(key)) return memberships.value[key]
    pendingMemberships.add(key)
    try {
      const me = await teamApi.me(teamId)
      const membership: TeamMembership = {
        teamId,
        userId,
        role: me.isMember ? (me.role ?? 'member') : 'guest',
        allowPermissions: me.allowPermissions ?? [],
        denyPermissions: me.denyPermissions ?? [],
      }
      applyMembership(membership)
      return membership
    } catch {
      return undefined
    } finally {
      pendingMemberships.delete(key)
    }
  }

  function putProfile(profile: TeamProfile) {
    profiles.value[profile.id] = profile
  }

  function patchMembershipOverrides(teamId: string, userId: string, allow: string[], deny: string[]) {
    const key = `${teamId}:${userId}`
    const membership = memberships.value[key]
    if (!membership) return
    memberships.value[key] = {
      ...membership,
      allowPermissions: allow as PermissionCode[],
      denyPermissions: deny as PermissionCode[],
    }
  }

  return { profiles, memberships, profileOf, membershipOf, applyMembership, ensureProfile, ensureMembership, putProfile, patchMembershipOverrides }
})
