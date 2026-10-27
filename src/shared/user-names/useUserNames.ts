import { ref } from 'vue'
import { authApi } from '../../features/auth/api'

/**
 * 用户 UUID → 显示名解析（操作主体展示：元数据修改者、修订作者等）。
 * 模块级缓存：同会话内每个 id 只查一次 /users/{id}/profile；
 * 404/不可见时缓存为 null（显示为截断 id）。
 */
const cache = ref<Map<string, string | null>>(new Map())
const inflight = new Map<string, Promise<string | null>>()

export function useUserNames() {
  const names = cache

  function resolve(id: string | undefined | null): string | null {
    if (!id || id === '00000000-0000-0000-0000-000000000000') return null
    if (cache.value.has(id)) return cache.value.get(id) ?? null
    if (inflight.has(id)) return null
    const pending = authApi
      .publicProfile(id)
      .then((profile) => profile.displayName)
      .catch(() => null)
    inflight.set(id, pending)
    void pending.then((name) => {
      cache.value.set(id, name)
      inflight.delete(id)
    })
    return null
  }

  return { names, resolve }
}
