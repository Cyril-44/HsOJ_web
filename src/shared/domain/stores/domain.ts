import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { useAuthStore } from '../../../features/auth/stores/auth'
import { teamApi } from '../../../features/team/api'
import { domainApi } from '../api'
import { siteRoleToDomainRole } from '../role-catalog'
import type {
  DomainMembership,
  DomainProfile,
  DomainRole,
} from '../types'
import { GLOBAL_DOMAIN_ID } from '../types'

const GLOBAL_PROFILE: DomainProfile = {
  id: GLOBAL_DOMAIN_ID,
  kind: 'global',
  name: 'HsOJ',
}

function nowIso(): string {
  return new Date().toISOString()
}

export const useDomainStore = defineStore('domain', () => {
  const auth = useAuthStore()

  const profiles = ref<Record<string, DomainProfile>>({
    [GLOBAL_DOMAIN_ID]: GLOBAL_PROFILE,
  })
  const memberships = ref<Record<string, DomainMembership>>({})
  /** 正在加载的 membership，键为 `${domainId}:${userId}`。 */
  const pendingMemberships = ref<Record<string, boolean>>({})

  function profileOf(domainId: string): DomainProfile | undefined {
    return profiles.value[domainId]
  }

  function membershipOf(
    domainId: string,
    userId: string | undefined,
  ): DomainMembership | undefined {
    if (!userId) return undefined
    return memberships.value[`${domainId}:${userId}`]
  }

  function applyMembership(membership: DomainMembership) {
    memberships.value[`${membership.domainId}:${membership.userId}`] = membership
  }

  /**
   * 全局域：任何已登录用户至少是 member，站点 admin/moderator 映射为
   * super_admin/admin。团队域：未加入即 guest（后端最终裁决）。
   */
  function fallbackMembership(
    domainId: string,
    userId: string,
    role: DomainRole,
    derived: boolean,
    overrides?: { allow?: string[]; deny?: string[] },
  ): DomainMembership {
    return {
      domainId,
      userId,
      role,
      allowPermissions: (overrides?.allow ?? []) as DomainMembership['allowPermissions'],
      denyPermissions: (overrides?.deny ?? []) as DomainMembership['denyPermissions'],
      loadedAt: nowIso(),
      derived,
    }
  }

  async function ensureProfile(domainId: string): Promise<DomainProfile | undefined> {
    if (profiles.value[domainId]) return profiles.value[domainId]
    if (domainId === GLOBAL_DOMAIN_ID) return GLOBAL_PROFILE
    // 专属域档案端点未定稿；先用可见团队列表匹配（私有团队对非成员不可见属预期）。
    const direct = await domainApi.profile(domainId)
    if (direct) {
      profiles.value[domainId] = direct
      return direct
    }
    try {
      const teams = (await teamApi.list()).items
      const team = teams.find((item) => item.id === domainId)
      if (team) {
        profiles.value[domainId] = {
          id: team.id,
          kind: 'team',
          name: team.name,
          ownerId: team.ownerId,
          createdAt: team.createdAt,
        }
        return profiles.value[domainId]
      }
    } catch {
      // 未登录或不可见：保留 undefined，UI 显示占位名。
    }
    return undefined
  }

  async function ensureMembership(domainId: string): Promise<DomainMembership | undefined> {
    const userId = auth.user?.id
    if (!userId) return undefined
    const key = `${domainId}:${userId}`
    if (memberships.value[key] || pendingMemberships.value[key]) {
      return memberships.value[key]
    }

    if (domainId === GLOBAL_DOMAIN_ID) {
      const role = siteRoleToDomainRole(auth.user?.role ?? 'user')
      const membership = fallbackMembership(domainId, userId, role, false)
      applyMembership(membership)
      return membership
    }

    pendingMemberships.value[key] = true
    try {
      const direct = await domainApi.membership(domainId)
      if (direct && direct.userId === userId) {
        applyMembership({ ...direct, loadedAt: nowIso(), derived: false })
        return memberships.value[key]
      }
      // 推导：owner 由团队档案判定，成员资格由成员列表判定，否则 guest。
      const [teamMembership, memberIds] = await Promise.all([
        ensureProfile(domainId),
        teamApi.members(domainId).catch(() => null),
      ])
      let role: DomainRole = 'guest'
      if (teamMembership?.ownerId === userId) role = 'owner'
      else if (memberIds?.items.includes(userId)) role = 'member'
      const membership = fallbackMembership(domainId, userId, role, true)
      applyMembership(membership)
      return membership
    } finally {
      pendingMemberships.value[key] = false
    }
  }

  /** 管理后台批量应用后，同步本地缓存避免二次请求。 */
  function patchMembershipOverrides(
    domainId: string,
    userId: string,
    allow: string[],
    deny: string[],
  ) {
    const key = `${domainId}:${userId}`
    const current = memberships.value[key]
    if (current) {
      memberships.value[key] = {
        ...current,
        allowPermissions: allow as DomainMembership['allowPermissions'],
        denyPermissions: deny as DomainMembership['denyPermissions'],
      }
    }
  }

  const isGlobalDomain = computed(() => (id: string) => id === GLOBAL_DOMAIN_ID)

  return {
    profiles,
    memberships,
    profileOf,
    membershipOf,
    ensureProfile,
    ensureMembership,
    patchMembershipOverrides,
    isGlobalDomain,
  }
})
