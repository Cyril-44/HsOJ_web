import { http, unwrapResponse } from '../../shared/api/http'
import type { SubmissionPage, SubmissionListQuery } from './api'
import type { BatchReadQuery, ContestBatch } from '../contest/types'

export type AdminBatch = {
  id: string
  contestId: string
  name?: string
  contestTitle: string
  ownerId: string
  ownerName: string
  createdAt: string
  status: ContestBatch['status']
  terminatedAt?: string | null
  canTerminate?: boolean
  totalContestants: number
  totalSolutions: number
  totalProblems: number
  skippedCount: number
}
export type AdminBatchPage = {
  items: AdminBatch[]
  total: number
  page: number
  pageSize: number
}
export type AdminBatchProgram = {
  label: string
  submissionId?: string
  status: string
  verdict: string
  score: number
  maxScore: number
}
export type AdminBatchDetail = {
  batch: AdminBatch
  problemLabels: string[]
  contestants: Array<{ name: string; programs: AdminBatchProgram[] }>
  total: number
  page: number
  pageSize: number
}

/** Platform-wide submission listing; the API enforces active-admin access. */
export const adminSubmissionApi = {
  listPaged: (query: SubmissionListQuery = {}) =>
    unwrapResponse<SubmissionPage>(
      http.get('/admin/submissions', {
        params: query,
        paramsSerializer: { indexes: null },
      }),
    ),
  listBatches: (
    query: {
      q?: string
      user?: string
      status?: ContestBatch['status']
      createdFrom?: string
      createdBefore?: string
      page?: number
      pageSize?: number
    } = {},
  ) =>
    unwrapResponse<AdminBatchPage>(
      http.get('/admin/submissions/batches', {
        params: query,
        paramsSerializer: { indexes: null },
      }),
    ),
  batch: (batchId: string) =>
    unwrapResponse<AdminBatchDetail>(
      http.get(`/admin/submissions/batches/${encodeURIComponent(batchId)}`),
    ),
  batchLog: (batchId: string, query: BatchReadQuery, signal?: AbortSignal) =>
    unwrapResponse<ContestBatch>(
      http.get(
        `/admin/submissions/batches/${encodeURIComponent(batchId)}/log`,
        {
          params: query,
          signal,
        },
      ),
    ),
}
