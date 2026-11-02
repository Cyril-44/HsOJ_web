import { http, unwrapResponse } from '../../shared/api/http'
import type {
  BlacklistEntry,
  TeamJoinByUuidRequest,
  TeamListScope,
  TeamMember,
  TeamMemberAddRequest,
  TeamMemberRemoveRequest,
  TeamProfile,
  TeamProfileUpdateRequest,
} from './types'

export type TeamJoinResult = {
  team: TeamProfile
  status: 'joined' | 'pending'
}

export const teamApi = {
  /** 服务端团队范围、搜索与单页查询。 */
  list: (
    query: {
      scope?: TeamListScope
      q?: string
      page?: number
      pageSize?: number
    } = {},
  ) =>
    unwrapResponse<{
      items: TeamProfile[]
      total: number
      page: number
      pageSize: number
    }>(http.get('/teams', { params: query })),

  create: (
    name: string,
    extra: { description?: string; isPublic?: boolean } = {},
  ) => unwrapResponse<TeamProfile>(http.post('/teams', { name, ...extra })),

  updateProfile: (teamId: string, payload: TeamProfileUpdateRequest) =>
    unwrapResponse<TeamProfile>(http.patch(`/teams/${teamId}`, payload)),

  /** 成员富列表：{userId, role, displayName}。 */
  members: (
    teamId: string,
    query: {
      q?: string
      role?: TeamMember['role']
      page?: number
      pageSize?: number
    } = {},
    signal?: AbortSignal,
  ) =>
    unwrapResponse<{
      items: TeamMember[]
      total: number
      page: number
      pageSize: number
    }>(http.get(`/teams/${teamId}/members`, { params: query, signal })),

  addMember: (teamId: string, payload: TeamMemberAddRequest) =>
    unwrapResponse<{ userId: string; role: TeamMember['role'] }>(
      http.post(`/teams/${teamId}/members`, payload),
    ),

  removeMember: (
    teamId: string,
    userId: string,
    payload: TeamMemberRemoveRequest,
  ) =>
    unwrapResponse<unknown>(
      http.delete(`/teams/${teamId}/members/${userId}`, { data: payload }),
    ).then(() => undefined),

  blacklist: (teamId: string) =>
    unwrapResponse<{ items: BlacklistEntry[] }>(
      http.get(`/teams/${teamId}/blacklist`),
    ),

  blacklistUser: (
    teamId: string,
    payload: { userId: string; reason: string },
  ) =>
    unwrapResponse<unknown>(
      http.post(`/teams/${teamId}/blacklist`, payload),
    ).then(() => undefined),

  unblacklistUser: (teamId: string, userId: string, reason: string) =>
    unwrapResponse<unknown>(
      http.delete(`/teams/${teamId}/blacklist/${userId}`, {
        data: { reason },
      }),
    ).then(() => undefined),

  joinByUuid: (payload: TeamJoinByUuidRequest) =>
    unwrapResponse<TeamJoinResult>(http.post('/teams/join-by-uuid', payload)),
}
