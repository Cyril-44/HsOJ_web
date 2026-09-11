import { http, unwrapResponse } from '../api/http'
import type { DomainMembership, DomainProfile } from './types'

/**
 * 域抽象 API。
 *
 * 注意：`GET /domains/{domainId}/me`（当前用户在域内的角色与覆盖位图）
 * 在 openapi.yaml 中尚未定稿；这里优先尝试调用，404/405 时由 store
 * 回退到 `/teams` + `/teams/{teamId}/members` 推导。端点上线后无需改页面。
 */
export const domainApi = {
  membership: (domainId: string) =>
    unwrapResponse<DomainMembership>(
      http.get(`/domains/${domainId}/me`),
    ).catch(() => null),

  profile: (domainId: string) =>
    unwrapResponse<DomainProfile>(
      http.get(`/domains/${domainId}`),
    ).catch(() => null),
}
