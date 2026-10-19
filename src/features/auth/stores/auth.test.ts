import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useAuthStore } from './auth'
import { authApi } from '../api'
import { refreshAccessToken } from '../../../shared/api/http'
import type { User } from '../types'

vi.mock('../api', () => ({ authApi: { me: vi.fn(), logout: vi.fn() } }))
vi.mock('../../../shared/api/http', () => ({ refreshAccessToken: vi.fn() }))

const user: User = {
  id: 'user-id',
  email: 'user@example.com',
  displayName: 'User',
  role: 'user',
  isActive: true,
  preferredLocale: 'zh-CN',
  defaultCodeOpen: false,
}

beforeEach(() => {
  const values = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  })
  vi.stubGlobal('window', new EventTarget())
  setActivePinia(createPinia())
  vi.mocked(authApi.me).mockReset().mockResolvedValue(user)
  vi.mocked(refreshAccessToken)
    .mockReset()
    .mockImplementation(async () => {
      localStorage.setItem('oj.accessToken', 'restored-token')
      return 'restored-token'
    })
})
afterEach(() => vi.unstubAllGlobals())

describe('persisted login bootstrap', () => {
  it('restores the user from the persistent cookie when local access token is missing', async () => {
    const auth = useAuthStore()
    await Promise.all([auth.loadCurrentUser(), auth.loadCurrentUser()])
    expect(refreshAccessToken).toHaveBeenCalledOnce()
    expect(authApi.me).toHaveBeenCalledOnce()
    expect(auth.isAuthenticated).toBe(true)
    expect(localStorage.getItem('oj.accessToken')).toBe('restored-token')
  })

  it('keeps the user and token when loading the profile fails temporarily', async () => {
    const auth = useAuthStore()
    auth.applyAuth({ user, accessToken: 'existing-token' })
    vi.mocked(authApi.me).mockRejectedValue(new Error('temporarily offline'))
    await auth.loadCurrentUser()
    expect(auth.isAuthenticated).toBe(true)
    expect(localStorage.getItem('oj.accessToken')).toBe('existing-token')
  })
})
