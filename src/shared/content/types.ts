/**
 * 博客（/blogs）与讨论（/discussions）共享的内容模型。
 * 两者的楼层/评论完全同构（Reply + ReplyRevision），仅集合端点不同，
 * 因此抽到 shared 层供两个 feature 复用。
 */

export type PostVisibility = 'public' | 'team' | 'private'

export type ModerationState = 'published' | 'hidden' | 'removed'

export type ContentRevisionState = 'active' | 'superseded' | 'retracted'

export type ModerationRequest = {
  state: ModerationState
  reason: string
}

export type ReplyReactionSummary = {
  emoji: string
  count: number
  reacted: boolean
}

/** 楼层（讨论楼层 / 博客评论共用，贴吧模式：floor 从 1 递增）。 */
export type Reply = {
  id: string
  parentId?: string
  floor: number
  authorId: string
  authorDisplayName?: string
  authorRole?: 'user' | 'moderator' | 'admin'
  authorTags?: string[]
  reactions?: ReplyReactionSummary[]
  body: string
  revisionNo: number
  state: ContentRevisionState
  createdAt: string
  updatedAt: string
  deletedAt?: string | null
  childCount: number
  parent?: Pick<Reply, 'id' | 'floor' | 'authorId' | 'authorDisplayName'>
}

export type ReplyRevision = {
  id: string
  revisionNo: number
  body: string
  state: ContentRevisionState
  changedBy: string
  reason?: string
  createdAt: string
}

export type ReplyRevisionMeta = Omit<ReplyRevision, 'body'>

export type ReplyCreateRequest = {
  parentId?: string
  body: string
}

export type ReplyUpdateRequest = {
  body: string
  reason?: string
}

export type ReplyListQuery = {
  view?: 'linear' | 'tree'
  q?: string
  sort?: 'floor' | 'createdAt'
  order?: 'asc' | 'desc'
  authorId?: string
  parentId?: string
  limit?: number
  cursor?: string
  page?: number
  pageSize?: number
}

export type ReplyListResult = {
  items: Reply[]
  nextCursor?: string
  total?: number
  page?: number
  pageSize?: number
}

export type ContentRevisionPage<T> = {
  items: T[]
  total: number
  page: number
  pageSize: number
}
