import { http, unwrapResponse } from '../../shared/api/http'
import type {
  SubmissionCreateRequest,
  SubmissionRevision,
  SubmissionView,
} from './types'

export const submissionApi = {
  list: () =>
    unwrapResponse<{ items: SubmissionView[]; nextCursor?: string | null }>(
      http.get('/submissions'),
    ),
  create: (payload: SubmissionCreateRequest) =>
    unwrapResponse<SubmissionView>(http.post('/submissions', payload)),
  detail: (id: string) =>
    unwrapResponse<SubmissionView>(http.get(`/submissions/${id}`)),
  result: (id: string) =>
    unwrapResponse<SubmissionRevision>(http.get(`/submissions/${id}/result`)),
  revisions: (id: string) =>
    unwrapResponse<{ items: SubmissionRevision[] }>(
      http.get(`/submissions/${id}/revisions`),
    ),
  rejudge: (id: string, reason: string) =>
    unwrapResponse<SubmissionView>(
      http.post(`/submissions/${id}/rejudge`, { reason }),
    ),
}
