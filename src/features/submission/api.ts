import { http, unwrapResponse } from '../../shared/api/http'
import type {
  SubmissionCreateRequest,
  SubmissionRevision,
  SubmissionView,
} from './types'

export type SubmissionListQuery = {
  /** mine=我的历史（默认）；public=公开广场；team=本团队完整提交流（需 teamId）。 */
  scope?: 'mine' | 'public' | 'team'
  problemSlug?: string
  contestId?: string
  /** 团队提交筛选（个人 vs 团队）。 */
  teamId?: string
  limit?: number
  cursor?: string
  /** 服务端搜索：q=题号/提交 ID 子串；user=提交人姓名子串或 UUID。 */
  q?: string
  user?: string
  /** 偏移分页（给出 page/pageSize 时后端返回单页 + total）。 */
  page?: number
  pageSize?: number
}

/** 服务端分页结果（/submissions 偏移分页模式）。 */
export type SubmissionPage = {
  items: SubmissionView[]
  total: number
  page: number
  pageSize: number
}

export const submissionApi = {
  list: (query: SubmissionListQuery = {}) =>
    unwrapResponse<{ items: SubmissionView[]; nextCursor?: string | null }>(
      http.get('/submissions', { params: query }),
    ),
  /** 单页拉取（服务端分页 + 搜索）。 */
  listPaged: (query: SubmissionListQuery = {}) =>
    unwrapResponse<SubmissionPage>(http.get('/submissions', { params: query })),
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
