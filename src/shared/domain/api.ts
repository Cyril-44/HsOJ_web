import { http, unwrapResponse } from '../api/http'
import type { DomainMembership, DomainProfile, HomeCountdown } from './types'

/**
 * 域抽象 API（openapi 已实现）：
 * - `GET /domains/{domainId}`：域档案（根域/团队域/个人域合成档案）；
 * - `GET /domains/{domainId}/me`：当前用户在该域的角色与 allow/deny 覆盖位图。
 */
export const domainApi = {
  profile: (domainId: string) =>
    unwrapResponse<DomainProfile>(http.get(`/domains/${domainId}`)),

  me: (domainId: string) =>
    unwrapResponse<{
      domainId: string
      isMember: boolean
      role?: 'member' | 'admin' | 'super_admin' | 'owner' | null
      allowPermissions: string[]
      denyPermissions: string[]
    }>(http.get(`/domains/${domainId}/me`)),

  /**
   * 更新域主页 Markdown 简介（designed 契约）：团队域 owner/super_admin，
   * 个人域作者本人，根域平台管理员。description 即主页简介块。
   */
  updateProfile: (
    domainId: string,
    payload: {
      description?: string
      iconUrl?: string
      countdowns?: HomeCountdown[]
      reason?: string
    },
  ) =>
    unwrapResponse<DomainProfile>(
      http.patch(`/domains/${domainId}/profile`, payload),
    ),
}

export type DomainMeResponse = Awaited<ReturnType<typeof domainApi.me>>

export function toMembership(
  domainId: string,
  userId: string,
  me: DomainMeResponse,
): DomainMembership {
  return {
    domainId,
    userId,
    role: me.isMember ? (me.role ?? 'member') : 'guest',
    allowPermissions: (me.allowPermissions ??
      []) as DomainMembership['allowPermissions'],
    denyPermissions: (me.denyPermissions ??
      []) as DomainMembership['denyPermissions'],
    loadedAt: new Date().toISOString(),
    derived: false,
  }
}
