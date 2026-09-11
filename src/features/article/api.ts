import { http, unwrapResponse } from '../../shared/api/http'
import { createReplyApi } from '../../shared/content/reply-api'
import type {
  ModerationRequest,
  Post,
  PostCreateRequest,
  PostListQuery,
  PostListResult,
  PostRevision,
  PostUpdateRequest,
} from './types'

export const postApi = {
  list: (query: PostListQuery = {}) =>
    unwrapResponse<PostListResult>(http.get('/posts', { params: query })),

  detail: (slug: string) =>
    unwrapResponse<{ post: Post; revisions: PostRevision[] }>(
      http.get(`/posts/${slug}`),
    ),

  create: (payload: PostCreateRequest) =>
    unwrapResponse<{ post: Post; revisions: PostRevision[] }>(
      http.post('/posts', payload),
    ),

  update: (slug: string, payload: PostUpdateRequest) =>
    unwrapResponse<{ post: Post; revisions: PostRevision[] }>(
      http.patch(`/posts/${slug}`, payload),
    ),

  retract: (slug: string, reason: string) =>
    unwrapResponse<unknown>(
      http.delete(`/posts/${slug}`, { data: { reason } }),
    ).then(() => undefined),

  restore: (slug: string, reason: string) =>
    unwrapResponse<{ post: Post; revisions: PostRevision[] }>(
      http.post(`/posts/${slug}/restore`, { reason }),
    ),

  revisions: (slug: string) =>
    unwrapResponse<{ items: PostRevision[] }>(
      http.get(`/posts/${slug}/revisions`),
    ),

  restoreRevision: (slug: string, revisionId: string, reason: string) =>
    unwrapResponse<{ post: Post; revisions: PostRevision[] }>(
      http.post(`/posts/${slug}/revisions/${revisionId}/restore`, { reason }),
    ),

  moderate: (slug: string, payload: ModerationRequest) =>
    unwrapResponse<{ post: Post }>(
      http.post(`/posts/${slug}/moderate`, payload),
    ),
}

/** 博客评论（贴吧楼层模式）：/posts/{slug}/comments + /comments/{id}。 */
export function commentsApi(slug: string) {
  return createReplyApi({
    collectionUrl: `/posts/${slug}/comments`,
    itemBase: '/comments',
  })
}
