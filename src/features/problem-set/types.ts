import type { ProblemSummary } from '../problem/types'

export type ProblemSetMetadata = {
  id: string
  name: string
  description: string
  ownerId?: string
  teamId?: string
  teamName?: string
  isPublic: boolean
  version: number
  canEdit: boolean
  canViewScores: boolean
  createdAt: string
  updatedAt: string
}
export type ProblemSetHistoryEntry = {
  version: number
  name: string
  isPublic: boolean
  createdAt: string
}
export type ProblemSetScoreRow = {
  userId: string
  displayName: string
  scores: { problemId: string; score: number }[]
}
export type ProblemSetScorePage = {
  items: ProblemSetScoreRow[]
  total: number
  page: number
  pageSize: number
  problems: ProblemSummary[]
  problemTotal: number
  problemPage: number
  problemPageSize: number
}
export type Paged<T> = {
  items: T[]
  total: number
  page: number
  pageSize: number
}
