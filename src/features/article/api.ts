import { http, unwrapResponse } from '../../shared/api/http'
import { createReplyApi } from '../../shared/content/reply-api'
import type {
  ModerationRequest,
  Post,
  PostCreateRequest,
  PostListQuery,
  PostListResult,
  PostRevision,
  PostRevisionPage,
  PostSettingsRequest,
  PostUpdateRequest,
} from './types'

export const postApi = {
  list: (query: PostListQuery = {}) =>
    unwrapResponse<PostListResult>(http.get('/blogs', { params: query })),

  detail: (slug: string) =>
    unwrapResponse<{ post: Post; revisions: PostRevision[] }>(
      http.get(`/blogs/${encodeURIComponent(slug)}`),
    ),

  create: (payload: PostCreateRequest) =>
    unwrapResponse<{ post: Post; revisions: PostRevision[] }>(
      http.post('/blogs', payload),
    ),

  update: (slug: string, payload: PostUpdateRequest) =>
    unwrapResponse<{ post: Post; revisions: PostRevision[] }>(
      http.patch(`/blogs/${encodeURIComponent(slug)}`, payload),
    ),

  retract: (slug: string, reason: string) =>
    unwrapResponse<unknown>(
      http.delete(`/blogs/${encodeURIComponent(slug)}`, { data: { reason } }),
    ).then(() => undefined),

  restore: (slug: string, reason: string) =>
    unwrapResponse<{ post: Post; revisions: PostRevision[] }>(
      http.post(`/blogs/${encodeURIComponent(slug)}/restore`, { reason }),
    ),

  revisions: (slug: string) =>
    unwrapResponse<PostRevisionPage>(
      http.get(`/blogs/${encodeURIComponent(slug)}/revisions`, {
        params: { page: 1, pageSize: 20 },
      }),
    ),

  revisionsPage: (slug: string, page: number) =>
    unwrapResponse<PostRevisionPage>(
      http.get(`/blogs/${encodeURIComponent(slug)}/revisions`, {
        params: { page, pageSize: 20 },
      }),
    ),

  revision: (slug: string, revisionNo: number) =>
    unwrapResponse<{ revision: PostRevision }>(
      http.get(`/blogs/${encodeURIComponent(slug)}/revisions/${revisionNo}`),
    ),

  restoreRevision: (slug: string, revisionId: string, reason: string) =>
    unwrapResponse<{ post: Post; revisions: PostRevision[] }>(
      http.post(
        `/blogs/${encodeURIComponent(slug)}/revisions/${revisionId}/restore`,
        { reason },
      ),
    ),

  moderate: (slug: string, payload: ModerationRequest) =>
    unwrapResponse<{ post: Post }>(
      http.post(`/blogs/${encodeURIComponent(slug)}/moderate`, payload),
    ),

  updateSettings: (slug: string, payload: PostSettingsRequest) =>
    unwrapResponse<{ isPinned: boolean; commentsLocked: boolean }>(
      http.patch(`/admin/blogs/${encodeURIComponent(slug)}/settings`, payload),
    ),

  vote: (slug: string, vote: import('./types').PostVoteValue) =>
    unwrapResponse<import('./types').PostVoteSummary>(
      http.put(`/blogs/${encodeURIComponent(slug)}/vote`, { vote }),
    ),
}

/** 博客评论 preserve their blog parent in every API path. */
export function commentsApi(slug: string) {
  const base = `/blogs/${encodeURIComponent(slug)}/comments`
  return createReplyApi({
    collectionUrl: base,
    itemBase: (id) => `${base}/${encodeURIComponent(id)}`,
  })
}
