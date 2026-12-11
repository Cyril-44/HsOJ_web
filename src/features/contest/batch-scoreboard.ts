export type BatchScoreboardCell = {
  label: string
  present: boolean
  submissionId?: string
  status: string
  verdict: string
  score: number
  maxScore: number
  active?: {
    phase: string
    completed: number
    total: number
    submissionId?: string
  }
}

export type BatchScoreboardRow = {
  rank: number
  contestant: string
  totalScore: number
  cells: BatchScoreboardCell[]
}

export type BatchScoreboardSortKey =
  'rank' | 'contestant' | 'total' | `problem:${string}`

export type BatchScoreboardSortDir = 'asc' | 'desc'

export function defaultSortDirection(
  key: BatchScoreboardSortKey,
): BatchScoreboardSortDir {
  if (key === 'rank' || key === 'contestant') return 'asc'
  return 'desc'
}
