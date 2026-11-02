import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { useAuthStore } from '../../../features/auth/stores/auth'
import { teamApi } from '../../../features/team/api'
import { domainApi, toMembership } from '../api'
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
   * super_admin/admin（与 /domains/0/me 返回一致，本地即时可得）。
   */
  function globalFallbackMembership(userId: string): DomainMembership {
    const role = siteRoleToDomainRole(auth.user?.role ?? 'user')
    return {
      domainId: GLOBAL_DOMAIN_ID,
      userId,
      role,
      allowPermissions: [],
      denyPermissions: [],
      loadedAt: nowIso(),
      derived: false,
    }
  }

  async function ensureProfile(domainId: string): Promise<DomainProfile | undefined> {
    if (profiles.value[domainId]) return profiles.value[domainId]
    if (domainId === GLOBAL_DOMAIN_ID) {
      // 根域档案也走 API（承载主页 Markdown 简介），失败时回退静态档案。
      try {
        const profile = await domainApi.profile(GLOBAL_DOMAIN_ID)
        profiles.value[GLOBAL_DOMAIN_ID] = { ...GLOBAL_PROFILE, ...profile }
      } catch {
        profiles.value[GLOBAL_DOMAIN_ID] = GLOBAL_PROFILE
      }
      return profiles.value[GLOBAL_DOMAIN_ID]
    }
    try {
      const profile = await domainApi.profile(domainId)
      profiles.value[domainId] = profile
      return profile
    } catch {
      // 端点不可用或不可见：保留 undefined，UI 显示占位名。
      return undefined
    }
  }

  /** 同步写回团队档案（创建/更新团队后调用），避免二次请求。 */
  function putProfile(profile: DomainProfile) {
    profiles.value[profile.id] = profile
  }

  async function ensureMembership(domainId: string): Promise<DomainMembership | undefined> {
    const userId = auth.user?.id
    if (!userId) return undefined
    const key = `${domainId}:${userId}`
    if (memberships.value[key] || pendingMemberships.value[key]) {
      return memberships.value[key]
    }

    if (domainId === GLOBAL_DOMAIN_ID) {
      const membership = globalFallbackMembership(userId)
      applyMembership(membership)
      return membership
    }

    pendingMemberships.value[key] = true
    try {
      const me = await domainApi.me(domainId)
      const membership = toMembership(domainId, userId, me)
      applyMembership(membership)
      return membership
    } catch {
      // /domains/{id}/me 不可用时回退：owner 由档案判定，成员由富成员列表判定。
      try {
        const [profile, memberList] = await Promise.all([
          profiles.value[domainId]
            ? Promise.resolve(profiles.value[domainId])
            : ensureProfile(domainId),
          teamApi.members(domainId, { q: userId, pageSize: 1 }).catch(() => null),
        ])
        let role: DomainRole = 'guest'
        if (profile?.ownerId === userId) role = 'owner'
        else if (memberList?.items.some((item) => item.userId === userId)) {
          role = 'member'
        }
        const membership: DomainMembership = {
          domainId,
          userId,
          role,
          allowPermissions: [],
          denyPermissions: [],
          loadedAt: nowIso(),
          derived: true,
        }
        applyMembership(membership)
        return membership
      } catch {
        return undefined
      }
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
    putProfile,
    applyMembership,
    patchMembershipOverrides,
    isGlobalDomain,
  }
})
