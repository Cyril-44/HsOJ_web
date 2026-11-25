import { ref } from 'vue'
import { authApi } from '../../features/auth/api'
import type { UserRole } from '../../features/auth/types'

export type UserIdentitySummary = {
  displayName: string
  role?: UserRole
  tags: string[]
  avatarUrl?: string
}

const NIL_UUID = '00000000-0000-0000-0000-000000000000'

/**
 * 用户 UUID → 公开身份解析（显示名、全站角色、自定义标签、头像）。
 * 模块级缓存：同会话内每个 id 只查一次 /users/{id}/profile；
 * 404/不可见时缓存为 null（退化显示截断 id）。
 */
const cache = ref<Map<string, string | null>>(new Map())
const identityCache = ref<Map<string, UserIdentitySummary | null>>(new Map())
const inflight = new Map<string, Promise<UserIdentitySummary | null>>()

function fetchIdentity(id: string) {
  if (inflight.has(id)) return inflight.get(id)!
  const pending = authApi
    .publicProfile(id)
    .then(
      (profile): UserIdentitySummary => ({
        displayName: profile.displayName,
        role: profile.role,
        tags: profile.tags ?? [],
        avatarUrl: profile.avatarUrl || undefined,
      }),
    )
    .catch(() => null)
  inflight.set(id, pending)
  void pending.then((summary) => {
    identityCache.value.set(id, summary)
    cache.value.set(id, summary?.displayName ?? null)
    inflight.delete(id)
  })
  return pending
}

export function primeUserIdentity(
  id: string | undefined | null,
  data: Partial<UserIdentitySummary>,
) {
  if (!id || id === NIL_UUID) return
  const existing = identityCache.value.get(id)
  if (existing) {
    identityCache.value.set(id, {
      displayName: data.displayName ?? existing.displayName,
      role: data.role ?? existing.role,
      tags: data.tags ?? existing.tags,
      avatarUrl: data.avatarUrl ?? existing.avatarUrl,
    })
    if (data.displayName) {
      cache.value.set(id, data.displayName)
    }
    return
  }
  if (data.displayName) {
    cache.value.set(id, data.displayName)
  }
  if (data.displayName !== undefined && data.role !== undefined && data.tags !== undefined) {
    identityCache.value.set(id, {
      displayName: data.displayName,
      role: data.role,
      tags: [...data.tags],
      avatarUrl: data.avatarUrl,
    })
  }
}

export function useUserNames() {
  const names = cache

  function resolve(id: string | undefined | null): string | null {
    if (!id || id === NIL_UUID) return null
    if (cache.value.has(id)) return cache.value.get(id) ?? null
    void fetchIdentity(id)
    return null
  }

  function resolveIdentity(
    id: string | undefined | null,
  ): UserIdentitySummary | null {
    if (!id || id === NIL_UUID) return null
    if (identityCache.value.has(id)) return identityCache.value.get(id) ?? null
    void fetchIdentity(id)
    return null
  }

  return { names, resolve, resolveIdentity, primeUserIdentity }
}
