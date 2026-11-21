import { http, unwrapResponse } from '../../shared/api/http'
import { createReplyApi } from '../../shared/content/reply-api'
import type {
  Discussion,
  DiscussionCreateRequest,
  DiscussionListQuery,
  DiscussionListResult,
  DiscussionLockRequest,
  DiscussionPinRequest,
  DiscussionRevision,
  DiscussionRevisionPage,
  DiscussionUpdateRequest,
} from './types'
import type { ModerationRequest } from '../../shared/content/types'

export const discussionApi = {
  list: (query: DiscussionListQuery = {}) =>
    unwrapResponse<DiscussionListResult>(
      http.get('/discussions', { params: query }),
    ),

  detail: (id: string) =>
    unwrapResponse<{ discussion: Discussion; revisions: DiscussionRevision[] }>(
      http.get(`/discussions/${id}`),
    ),

  create: (payload: DiscussionCreateRequest) =>
    unwrapResponse<{ discussion: Discussion; revisions: DiscussionRevision[] }>(
      http.post('/discussions', payload),
    ),

  update: (id: string, payload: DiscussionUpdateRequest) =>
    unwrapResponse<{ discussion: Discussion; revisions: DiscussionRevision[] }>(
      http.patch(`/discussions/${id}`, payload),
    ),

  retract: (id: string, reason: string) =>
    unwrapResponse<unknown>(
      http.delete(`/discussions/${id}`, { data: { reason } }),
    ).then(() => undefined),

  restore: (id: string, reason: string) =>
    unwrapResponse<{ discussion: Discussion; revisions: DiscussionRevision[] }>(
      http.post(`/discussions/${id}/restore`, { reason }),
    ),

  revisions: (id: string) =>
    unwrapResponse<DiscussionRevisionPage>(
      http.get(`/discussions/${id}/revisions`, {
        params: { page: 1, pageSize: 20 },
      }),
    ),

  revisionsPage: (id: string, page: number) =>
    unwrapResponse<DiscussionRevisionPage>(
      http.get(`/discussions/${id}/revisions`, {
        params: { page, pageSize: 20 },
      }),
    ),

  revision: (id: string, revisionNo: number) =>
    unwrapResponse<{ revision: DiscussionRevision }>(
      http.get(`/discussions/${id}/revisions/${revisionNo}`),
    ),

  restoreRevision: (id: string, revisionId: string, reason: string) =>
    unwrapResponse<{ discussion: Discussion; revisions: DiscussionRevision[] }>(
      http.post(`/discussions/${id}/revisions/${revisionId}/restore`, {
        reason,
      }),
    ),

  lock: (id: string, payload: DiscussionLockRequest) =>
    unwrapResponse<{ discussion: Discussion }>(
      http.post(`/discussions/${id}/lock`, payload),
    ),

  pin: (id: string, payload: DiscussionPinRequest) =>
    unwrapResponse<{ discussion: Discussion }>(
      http.post(`/discussions/${id}/pin`, payload),
    ),

  moderate: (id: string, payload: ModerationRequest) =>
    unwrapResponse<{ discussion: Discussion }>(
      http.post(`/discussions/${id}/moderate`, payload),
    ),
}

/** Discussion replies keep their discussion parent in every API path. */
export function floorsApi(discussionId: string) {
  const base = `/discussions/${encodeURIComponent(discussionId)}/replies`
  return createReplyApi({
    collectionUrl: base,
    itemBase: (id) => `${base}/${encodeURIComponent(id)}`,
  })
}
