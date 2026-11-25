import { createSSRApp, defineComponent, h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const publicProfileMock = vi.hoisted(() => vi.fn())

vi.mock('../../features/auth/api', () => ({
  authApi: {
    publicProfile: publicProfileMock,
  },
}))

import UserIdentity from './UserIdentity.vue'
import { primeUserIdentity, useUserNames } from '../user-names/useUserNames'

const RouterLinkStub = defineComponent({
  props: { to: { type: String, default: '' } },
  setup(props, { attrs, slots }) {
    return () =>
      h(
        'a',
        { href: props.to, class: attrs.class, title: attrs.title },
        slots.default?.(),
      )
  },
})

async function renderIdentity(props: Record<string, unknown>) {
  const app = createSSRApp({
    render: () => h(UserIdentity, props),
  })
  app.component('RouterLink', RouterLinkStub)
  return renderToString(app)
}

describe('UserIdentity & useUserNames', () => {
  beforeEach(() => {
    publicProfileMock.mockReset()
  })

  it('colors username by site role and renders only custom tags without role badge pills', async () => {
    const adminHtml = await renderIdentity({
      userId: '11111111-1111-1111-1111-111111111111',
      displayName: 'Alice',
      role: 'admin',
      tags: ['出题组', 'OIer'],
    })
    expect(adminHtml).toContain('role-admin')
    expect(adminHtml).toContain('Alice')
    expect(adminHtml).toContain('出题组')
    expect(adminHtml).toContain('OIer')
    expect(adminHtml).not.toContain('user-role-badge')

    const modHtml = await renderIdentity({
      userId: '22222222-2222-2222-2222-222222222222',
      displayName: 'Bob',
      role: 'moderator',
      tags: ['版主助手'],
    })
    expect(modHtml).toContain('role-moderator')
    expect(modHtml).toContain('Bob')
    expect(modHtml).toContain('版主助手')
    expect(modHtml).not.toContain('user-role-badge')

    const userHtml = await renderIdentity({
      userId: '33333333-3333-3333-3333-333333333333',
      displayName: 'Carol',
      role: 'user',
      tags: [],
    })
    expect(userHtml).toContain('Carol')
    expect(userHtml).not.toContain('role-admin')
    expect(userHtml).not.toContain('role-moderator')
    expect(userHtml).not.toContain('user-role-badge')
  })

  it('preserves avatar when showAvatar is enabled', async () => {
    const html = await renderIdentity({
      userId: '44444444-4444-4444-4444-444444444444',
      displayName: 'Dave',
      role: 'moderator',
      tags: ['测试'],
      avatarUrl: '',
      showAvatar: true,
    })
    expect(html).toContain('user-identity-avatar')
    expect(html).toContain('role-moderator')
    expect(html).toContain('测试')
  })

  it('caches resolved user identity (role + tags + avatarUrl) once per userId', async () => {
    const id = '55555555-5555-5555-5555-555555555555'
    publicProfileMock.mockResolvedValue({
      userId: id,
      displayName: 'Eve',
      bio: '',
      signature: '',
      avatarUrl: 'https://example.com/a.png',
      role: 'admin',
      tags: ['金牌'],
      updatedAt: '2026-11-25T00:00:00Z',
    })

    const { resolveIdentity, resolve } = useUserNames()
    expect(resolveIdentity(id)).toBeNull()
    await new Promise((r) => setTimeout(r, 10))
    expect(publicProfileMock).toHaveBeenCalledTimes(1)
    expect(resolve(id)).toBe('Eve')
    expect(resolveIdentity(id)).toEqual({
      displayName: 'Eve',
      role: 'admin',
      tags: ['金牌'],
      avatarUrl: 'https://example.com/a.png',
    })
    // Subsequent call uses cache without extra fetch
    expect(resolveIdentity(id)?.role).toBe('admin')
    expect(publicProfileMock).toHaveBeenCalledTimes(1)

    const id2 = '66666666-6666-6666-6666-666666666666'
    primeUserIdentity(id2, {
      displayName: 'Frank',
      role: 'moderator',
      tags: ['热心'],
    })
    expect(resolveIdentity(id2)).toEqual({
      displayName: 'Frank',
      role: 'moderator',
      tags: ['热心'],
      avatarUrl: undefined,
    })
    expect(publicProfileMock).toHaveBeenCalledTimes(1)
  })
})
