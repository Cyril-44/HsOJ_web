import { http, unwrapResponse } from '../../shared/api/http'
import type { Team, TeamMemberAddRequest } from './types'

export const teamApi = {
  list: () => unwrapResponse<{ items: Team[] }>(http.get('/teams')),
  create: (name: string) => unwrapResponse<Team>(http.post('/teams', { name })),
  members: (teamId: string) =>
    unwrapResponse<{ items: string[] }>(http.get(`/teams/${teamId}/members`)),
  addMember: (teamId: string, payload: TeamMemberAddRequest) =>
    unwrapResponse<{ items: string[] }>(
      http.post(`/teams/${teamId}/members`, payload),
    ),
}
