import { http, unwrapResponse } from '../api/http'
import type {
  Reply,
  ReplyCreateRequest,
  ReplyListQuery,
  ReplyListResult,
  ReplyReactionSummary,
  ReplyRevision,
  ReplyRevisionMeta,
  ReplyUpdateRequest,
} from './types'

/**
 * 楼层/评论的统一操作面。博客评论与讨论楼层只有两个 URL 差异：
 * Replies share one contract while each resource keeps the parent in both
 * collection and item URLs.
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
  setReaction: (
    id: string,
    emoji: string,
    reacted: boolean,
  ) => Promise<{ reactions: ReplyReactionSummary[] }>
}

export function createReplyApi(config: {
  collectionUrl: string
  itemBase: string | ((id: string) => string)
}): ReplyApi {
  const { collectionUrl, itemBase } = config
  const itemUrl = (id: string) =>
    `${typeof itemBase === 'function' ? itemBase(id) : `${itemBase}/${id}`}`
  return {
    list: (query = {}) =>
      unwrapResponse<ReplyListResult>(
        http.get(collectionUrl, { params: query }),
      ),
    create: (payload) =>
      unwrapResponse<Reply>(http.post(collectionUrl, payload)),
    update: (id, payload) =>
      unwrapResponse<Reply>(http.patch(itemUrl(id), payload)),
    remove: (id, reason) =>
      unwrapResponse<unknown>(
        http.delete(itemUrl(id), { data: { reason } }),
      ).then(() => undefined),
    restore: (id, reason) =>
      unwrapResponse<Reply>(http.post(`${itemUrl(id)}/restore`, { reason })),
    revisions: (id, page = 1) =>
      unwrapResponse<{
        items: ReplyRevisionMeta[]
        total: number
        page: number
        pageSize: number
      }>(
        http.get(`${itemUrl(id)}/revisions`, {
          params: { page, pageSize: 20 },
        }),
      ),
    revision: (id, revisionNo) =>
      unwrapResponse<{ revision: ReplyRevision }>(
        http.get(`${itemUrl(id)}/revisions/${revisionNo}`),
      ),
    get: (id) => unwrapResponse<Reply>(http.get(itemUrl(id))),
    restoreRevision: (id, revisionId, reason) =>
      unwrapResponse<Reply>(
        http.post(`${itemUrl(id)}/revisions/${revisionId}/restore`, {
          reason,
        }),
      ),
    setReaction: (id, emoji, reacted) =>
      unwrapResponse<{ reactions: ReplyReactionSummary[] }>(
        http.put(`${itemUrl(id)}/reactions`, { emoji, reacted }),
      ),
  }
}
