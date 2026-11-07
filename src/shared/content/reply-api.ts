import { http, unwrapResponse } from '../api/http'
import type {
  Reply,
  ReplyCreateRequest,
  ReplyListQuery,
  ReplyListResult,
  ReplyRevision,
  ReplyRevisionMeta,
  ReplyUpdateRequest,
} from './types'

/**
 * 楼层/评论的统一操作面。博客评论与讨论楼层只有两个 URL 差异：
 * 集合端点（/posts/{slug}/comments vs /discussions/{id}/posts）与
 * 条目端点前缀（/comments vs /discussion-posts），其余契约完全一致。
 */
export type ReplyApi = {
  list: (query?: ReplyListQuery) => Promise<ReplyListResult>
  create: (payload: ReplyCreateRequest) => Promise<Reply>
  update: (id: string, payload: ReplyUpdateRequest) => Promise<Reply>
  remove: (id: string, reason: string) => Promise<void>
  restore: (id: string, reason: string) => Promise<Reply>
  revisions: (
    id: string,
    page?: number,
  ) => Promise<{
    items: ReplyRevisionMeta[]
    total: number
    page: number
    pageSize: number
  }>
  revision: (
    id: string,
    revisionNo: number,
  ) => Promise<{ revision: ReplyRevision }>
  get: (id: string) => Promise<Reply>
  restoreRevision: (
    id: string,
    revisionId: string,
    reason: string,
  ) => Promise<Reply>
}

export function createReplyApi(config: {
  collectionUrl: string
  itemBase: string
}): ReplyApi {
  const { collectionUrl, itemBase } = config
  return {
    list: (query = {}) =>
      unwrapResponse<ReplyListResult>(
        http.get(collectionUrl, { params: query }),
      ),
    create: (payload) =>
      unwrapResponse<Reply>(http.post(collectionUrl, payload)),
    update: (id, payload) =>
      unwrapResponse<Reply>(http.patch(`${itemBase}/${id}`, payload)),
    remove: (id, reason) =>
      unwrapResponse<unknown>(
        http.delete(`${itemBase}/${id}`, { data: { reason } }),
      ).then(() => undefined),
    restore: (id, reason) =>
      unwrapResponse<Reply>(http.post(`${itemBase}/${id}/restore`, { reason })),
    revisions: (id, page = 1) =>
      unwrapResponse<{
        items: ReplyRevisionMeta[]
        total: number
        page: number
        pageSize: number
      }>(
        http.get(`${itemBase}/${id}/revisions`, {
          params: { page, pageSize: 20 },
        }),
      ),
    revision: (id, revisionNo) =>
      unwrapResponse<{ revision: ReplyRevision }>(
        http.get(`${itemBase}/${id}/revisions/${revisionNo}`),
      ),
    get: (id) => unwrapResponse<Reply>(http.get(`${itemBase}/${id}`)),
    restoreRevision: (id, revisionId, reason) =>
      unwrapResponse<Reply>(
        http.post(`${itemBase}/${id}/revisions/${revisionId}/restore`, {
          reason,
        }),
      ),
  }
}
