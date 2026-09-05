import { http } from '../../shared/api/http'
import type { Team } from './types'

export const teamApi = {
  list: () => http.get<Team[]>('/teams'),
  create: (name: string) => http.post<Team>('/teams', { name }),
  members: (slug: string) => http.get(`/teams/${slug}/members`),
  problemSets: (slug: string) => http.get(`/teams/${slug}/problem-sets`),
  contests: (slug: string) => http.get(`/teams/${slug}/contests`),
  drive: (slug: string) => http.get(`/teams/${slug}/drive`),
}
