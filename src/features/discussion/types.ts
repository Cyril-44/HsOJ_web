import type {
  ContentRevisionState,
  ModerationState,
} from '../../shared/content/types'

export type {
  ContentRevisionState,
  ModerationRequest,
  ModerationState,
} from '../../shared/content/types'

export type Discussion = {
  id: string
  teamId?: string
  authorId: string
  authorDisplayName?: string
  authorRole?: 'user' | 'moderator' | 'admin'
  authorTags?: string[]
  title: string
  body: string
  isLocked: boolean
  isPinned: boolean
  moderationState: ModerationState
  currentRevisionId?: string
  revisionNo: number
  floorCount: number
  deletedAt?: string | null
  createdAt: string
  updatedAt: string
}

export type DiscussionListItem = {
  id: string
  teamId?: string
  authorId: string
  authorDisplayName?: string
  authorRole?: 'user' | 'moderator' | 'admin'
  authorTags?: string[]
  title: string
  isLocked: boolean
  isPinned: boolean
  moderationState: ModerationState
  floorCount: number
  createdAt: string
  updatedAt: string
}

export type DiscussionRevision = {
  id: string
  revisionNo: number
  title: string
  body: string
  state: ContentRevisionState
  changedBy: string
  reason?: string
  createdAt: string
}

export type DiscussionRevisionMeta = Omit<DiscussionRevision, 'body'>
export type DiscussionRevisionPage = {
  items: DiscussionRevisionMeta[]
  total: number
  page: number
  pageSize: number
}

export type DiscussionListQuery = {
  page?: number
  pageSize?: number
  q?: string
  sort?: 'createdAt' | 'updatedAt' | 'floorCount'
  order?: 'asc' | 'desc'
  teamId?: string
  authorId?: string
  pinned?: boolean
  createdFrom?: string
  createdBefore?: string
  limit?: number
  cursor?: string
}

export type DiscussionListResult = {
  total: number
  page?: number
  pageSize?: number
  items: DiscussionListItem[]
  nextCursor?: string
}

export type DiscussionCreateRequest = {
  teamId?: string
  title: string
  body: string
}

export type DiscussionUpdateRequest = {
  title?: string
  body?: string
  reason?: string
}

export type DiscussionLockRequest = {
  locked: boolean
  reason: string
}

export type DiscussionPinRequest = {
  pinned: boolean
  reason: string
}
