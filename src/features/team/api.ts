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
  TeamSettingsUpdateRequest,
} from './types'

export type TeamJoinResult = {
  team: TeamProfile
  status: 'joined' | 'pending'
}

export type TeamProfileRevision = {
  id: string
  teamId: string
  revision: number
  changedBy: string
  reason: string
  createdAt: string
  profile?: Pick<TeamProfile, 'name' | 'description' | 'iconUrl'>
}

export const teamApi = {
  me: (teamId: string) =>
    unwrapResponse<{
      teamId: string
      isMember: boolean
      role?: import('./types').TeamRole | null
      allowPermissions: import('../../shared/domain/types').PermissionCode[]
      denyPermissions: import('../../shared/domain/types').PermissionCode[]
    }>(http.get(`/teams/${teamId}/me`)),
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

  profile: (teamId: string) =>
    unwrapResponse<TeamProfile>(http.get(`/teams/${teamId}`)),

  updateProfile: (teamId: string, payload: TeamProfileUpdateRequest) =>
    unwrapResponse<TeamProfile>(http.patch(`/teams/${teamId}/profile`, payload)),

  updateSettings: (teamId: string, payload: TeamSettingsUpdateRequest) =>
    unwrapResponse<TeamProfile>(http.patch(`/teams/${teamId}`, payload)),

  profileHistory: (teamId: string, page = 1) =>
    unwrapResponse<{ items: TeamProfileRevision[]; total: number; page: number; pageSize: number }>(
      http.get(`/teams/${teamId}/history`, { params: { page } }),
    ),

  profileHistoryDetail: (teamId: string, revisionId: string) =>
    unwrapResponse<TeamProfileRevision>(http.get(`/teams/${teamId}/history/${revisionId}`)),

  restoreProfileHistory: (teamId: string, revisionId: string, reason: string) =>
    unwrapResponse<TeamProfileRevision>(
      http.post(`/teams/${teamId}/history/${revisionId}/restore`, { reason }),
    ),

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
    }>(http.get(`/teams/${teamId}/users`, { params: query, signal })),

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
