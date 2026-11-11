import type {
  ContentRevisionState,
  ModerationState,
  PostVisibility,
} from '../../shared/content/types'

export type {
  ContentRevisionState,
  ModerationRequest,
  ModerationState,
  PostVisibility,
} from '../../shared/content/types'

export type Post = {
  id: string
  domainId: string
  authorId: string
  slug: string
  title: string
  body: string
  visibility: PostVisibility
  moderationState: ModerationState
  isPinned: boolean
  commentsLocked: boolean
  currentRevisionId?: string
  revisionNo: number
  commentCount: number
  deletedAt?: string | null
  createdAt: string
  updatedAt: string
}

export type PostListItem = {
  id: string
  domainId: string
  authorId: string
  authorDisplayName?: string
  slug: string
  title: string
  visibility: PostVisibility
  moderationState: ModerationState
  isPinned: boolean
  commentsLocked: boolean
  commentCount?: number
  createdAt: string
  updatedAt: string
}

export type PostRevision = {
  id: string
  revisionNo: number
  title: string
  body: string
  visibility: PostVisibility
  state: ContentRevisionState
  changedBy: string
  reason?: string
  createdAt: string
}

export type PostRevisionMeta = Omit<PostRevision, 'body'>
export type PostRevisionPage = {
  items: PostRevisionMeta[]
  total: number
  page: number
  pageSize: number
}

export type PostListQuery = {
  page?: number
  pageSize?: number
  q?: string
  sort?: 'createdAt' | 'updatedAt' | 'title'
  order?: 'asc' | 'desc'
  domainId?: string
  authorId?: string
  visibility?: PostVisibility
  createdFrom?: string
  createdBefore?: string
  limit?: number
  cursor?: string
}

export type PostListResult = {
  total: number
  page?: number
  pageSize?: number
  items: PostListItem[]
  nextCursor?: string
}

export type PostCreateRequest = {
  domainId?: string
  slug: string
  title: string
  body: string
  visibility?: PostVisibility
}

export type PostUpdateRequest = {
  title?: string
  body?: string
  visibility?: PostVisibility
  reason?: string
}

export type PostSettingsRequest = {
  pinned?: boolean
  commentsLocked?: boolean
  reason: string
}
