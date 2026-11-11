import { http, unwrapResponse } from '../../shared/api/http'
import type { ProblemSummary } from '../problem/types'
import type {
  Paged,
  ProblemSetHistoryEntry,
  ProblemSetMetadata,
  ProblemSetScorePage,
} from './types'

const base = '/problem-sets'
export const problemSetApi = {
  list: (
    query: {
      teamId?: string
      scope?: 'public' | 'mine'
      q?: string
      page?: number
      pageSize?: number
    } = {},
  ) =>
    unwrapResponse<Paged<ProblemSetMetadata>>(
      http.get(base, { params: query }),
    ),
  create: (payload: {
    name: string
    description: string
    isPublic: boolean
    teamId?: string
  }) => unwrapResponse<ProblemSetMetadata>(http.post(base, payload)),
  get: (id: string) =>
    unwrapResponse<ProblemSetMetadata>(
      http.get(`${base}/${encodeURIComponent(id)}`),
    ),
  update: (
    id: string,
    payload: {
      expectedVersion: number
      name?: string
      description?: string
      isPublic?: boolean
      addProblemId?: string
      removeProblemId?: string
    },
  ) =>
    unwrapResponse<ProblemSetMetadata>(
      http.patch(`${base}/${encodeURIComponent(id)}`, payload),
    ),
  problems: (id: string, query: { page?: number; pageSize?: number } = {}) =>
    unwrapResponse<Paged<ProblemSummary>>(
      http.get(`${base}/${encodeURIComponent(id)}/problems`, { params: query }),
    ),
  scores: (
    id: string,
    query: {
      page?: number
      pageSize?: number
      problemPage?: number
      problemPageSize?: number
    } = {},
  ) =>
    unwrapResponse<ProblemSetScorePage>(
      http.get(`${base}/${encodeURIComponent(id)}/scores`, { params: query }),
    ),
  history: (id: string, query: { page?: number; pageSize?: number } = {}) =>
    unwrapResponse<Paged<ProblemSetHistoryEntry>>(
      http.get(`${base}/${encodeURIComponent(id)}/history`, { params: query }),
    ),
  restore: (id: string, version: number, expectedVersion: number) =>
    unwrapResponse<ProblemSetMetadata>(
      http.post(
        `${base}/${encodeURIComponent(id)}/history/${version}/restore`,
        { expectedVersion },
      ),
    ),
}
