import type {
  ContestBatch,
  ContestBatchLog,
  ContestBatchSkipReason,
} from './types'

export type UnifiedBatchLogRow =
  | {
      key: string
      kind: 'skipped'
      cursor: number
      path: string
      reason: ContestBatchSkipReason
      finishedAt: string
    }
  | {
      key: string
      kind: 'active'
      contestant: string
      label: string
      submissionId?: string
      phase: string
      completed: number
      total: number
      timestamp: string
    }
  | {
      key: string
      kind: 'result'
      cursor: number
      contestant: string
      label: string
      submissionId?: string
      verdict: string
      score: number
      maxScore: number
      finishedAt: string
      justCompleted?: boolean
    }

export type BatchLogLedger = {
  order: string[]
  byKey: Map<string, UnifiedBatchLogRow>
}

export function createBatchLogLedger(): BatchLogLedger {
  return {
    order: [],
    byKey: new Map(),
  }
}

export function programRowKey(contestant: string, label: string): string {
  return `prog:${encodeURIComponent(contestant.toLowerCase())}:${encodeURIComponent(label.toLowerCase())}`
}

/**
 * Reconcile persisted batch logs and live activePrograms into a stable ledger.
 * Active entries stay at their existing row index and update in place when
 * their terminal result arrives in logs.
 */
export function reconcileBatchLogLedger(
  previous: BatchLogLedger,
  input: {
    logs: ContestBatchLog[]
    activePrograms: ContestBatch['activePrograms']
    batchDone: boolean
    hasMore: boolean
    nowIso?: string
  },
): BatchLogLedger {
  const order = [...previous.order]
  const byKey = new Map<string, UnifiedBatchLogRow>(previous.byKey)
  const fallbackTime = input.nowIso ?? new Date().toISOString()

  const ensureKey = (key: string) => {
    if (!byKey.has(key)) order.push(key)
  }

  for (const item of input.logs) {
    if (item.kind === 'skipped') {
      const key = `skip:${item.cursor}`
      ensureKey(key)
      byKey.set(key, {
        key,
        kind: 'skipped',
        cursor: item.cursor,
        path: item.path,
        reason: item.reason,
        finishedAt: item.finishedAt,
      })
      continue
    }
    const key = programRowKey(item.contestant, item.label)
    const prev = byKey.get(key)
    const transitioned = prev?.kind === 'active'
    ensureKey(key)
    byKey.set(key, {
      key,
      kind: 'result',
      cursor: item.cursor,
      contestant: item.contestant,
      label: item.label,
      submissionId:
        item.submissionId ??
        (prev && prev.kind !== 'skipped' ? prev.submissionId : undefined),
      verdict: item.verdict,
      score: item.score,
      maxScore: item.maxScore,
      finishedAt: item.finishedAt,
      justCompleted: transitioned,
    })
  }

  const currentActiveKeys = new Set<string>()
  for (const prog of input.batchDone ? [] : input.activePrograms) {
    const key = programRowKey(prog.contestant, prog.label)
    currentActiveKeys.add(key)
    const existing = byKey.get(key)
    // Never let a delayed active snapshot overwrite an already completed result.
    if (existing?.kind === 'result') continue
    const timestamp =
      prog.startedAt ||
      (existing?.kind === 'active' ? existing.timestamp : '') ||
      fallbackTime
    ensureKey(key)
    byKey.set(key, {
      key,
      kind: 'active',
      contestant: prog.contestant,
      label: prog.label,
      submissionId:
        prog.submissionId ??
        (existing && existing.kind !== 'skipped'
          ? existing.submissionId
          : undefined),
      phase: prog.phase,
      completed: prog.completed,
      total: prog.total,
      timestamp,
    })
  }

  // Drop orphaned active rows once the batch is finished and no more cursor pages remain,
  // or if an active row disappeared before completion due to re-sync.
  const prunedOrder = order.filter((key) => {
    const row = byKey.get(key)
    if (!row) return false
    if (row.kind !== 'active') return true
    if (currentActiveKeys.has(key)) return true
    if (input.batchDone && !input.hasMore) {
      byKey.delete(key)
      return false
    }
    return true
  })

  return { order: prunedOrder, byKey }
}

export function ledgerRows(ledger: BatchLogLedger): UnifiedBatchLogRow[] {
  const out: UnifiedBatchLogRow[] = []
  for (const key of ledger.order) {
    const row = ledger.byKey.get(key)
    if (row) out.push(row)
  }
  return out
}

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
  | 'rank'
  | 'contestant'
  | 'total'
  | `problem:${string}`

export type BatchScoreboardSortDir = 'asc' | 'desc'

export function defaultSortDirection(
  key: BatchScoreboardSortKey,
): BatchScoreboardSortDir {
  if (key === 'rank' || key === 'contestant') return 'asc'
  return 'desc'
}

export function compareContestantNames(left: string, right: string): number {
  return left.localeCompare(right, undefined, {
    numeric: true,
    sensitivity: 'base',
  })
}

export function computeCompetitionRanks<
  T extends { contestant: string; totalScore: number },
>(rows: readonly T[]): Array<T & { rank: number }> {
  const sorted = [...rows].sort((a, b) => {
    if (b.totalScore !== a.totalScore) return b.totalScore - a.totalScore
    return compareContestantNames(a.contestant, b.contestant)
  })
  let rank = 1
  return sorted.map((row, index) => {
    if (index > 0 && sorted[index - 1]!.totalScore !== row.totalScore) {
      rank = index + 1
    }
    return { ...row, rank }
  })
}

export function sortScoreboardRows(
  rows: readonly BatchScoreboardRow[],
  key: BatchScoreboardSortKey,
  dir: BatchScoreboardSortDir,
): BatchScoreboardRow[] {
  const factor = dir === 'asc' ? 1 : -1
  const problemLabel = key.startsWith('problem:')
    ? key.slice('problem:'.length).toLowerCase()
    : ''

  return [...rows].sort((left, right) => {
    if (key === 'rank') {
      if (left.rank !== right.rank) return (left.rank - right.rank) * factor
      return compareContestantNames(left.contestant, right.contestant)
    }
    if (key === 'contestant') {
      const cmp = compareContestantNames(left.contestant, right.contestant)
      if (cmp !== 0) return cmp * factor
      return left.rank - right.rank
    }
    if (key === 'total') {
      if (left.totalScore !== right.totalScore) {
        return (left.totalScore - right.totalScore) * factor
      }
      if (left.rank !== right.rank) return left.rank - right.rank
      return compareContestantNames(left.contestant, right.contestant)
    }

    const leftCell = left.cells.find(
      (c) => c.label.toLowerCase() === problemLabel,
    )
    const rightCell = right.cells.find(
      (c) => c.label.toLowerCase() === problemLabel,
    )
    const leftPresent = Boolean(leftCell?.present)
    const rightPresent = Boolean(rightCell?.present)
    // Missing problem cells always stay after present cells regardless of direction.
    if (leftPresent !== rightPresent) return leftPresent ? -1 : 1
    if (leftPresent && rightPresent) {
      const leftScore = leftCell!.score
      const rightScore = rightCell!.score
      if (leftScore !== rightScore) {
        return (leftScore - rightScore) * factor
      }
    }
    if (left.rank !== right.rank) return left.rank - right.rank
    return compareContestantNames(left.contestant, right.contestant)
  })
}
