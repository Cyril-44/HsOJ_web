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
  rows: UnifiedBatchLogRow[]
  positions: Map<string, number>
  activeKeys: Set<string>
}

export function createBatchLogLedger(): BatchLogLedger {
  return {
    rows: [],
    positions: new Map(),
    activeKeys: new Set(),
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
  const { rows, positions, activeKeys } = previous
  const fallbackTime = input.nowIso ?? new Date().toISOString()
  const get = (key: string) => {
    const pos = positions.get(key)
    return pos === undefined ? undefined : rows[pos]
  }
  const put = (key: string, row: UnifiedBatchLogRow) => {
    const pos = positions.get(key)
    if (pos !== undefined) rows[pos] = row
    else {
      positions.set(key, rows.length)
      rows.push(row)
    }
  }

  for (const item of input.logs) {
    if (item.kind === 'skipped') {
      const key = `skip:${item.cursor}`
      put(key, {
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
    const prev = get(key)
    activeKeys.delete(key)
    const transitioned = prev?.kind === 'active'
    put(key, {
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

  for (const prog of input.batchDone ? [] : input.activePrograms) {
    const key = programRowKey(prog.contestant, prog.label)
    const existing = get(key)
    // Never let a delayed active snapshot overwrite an already completed result.
    if (existing?.kind === 'result') continue
    activeKeys.add(key)
    const timestamp =
      prog.startedAt ||
      (existing?.kind === 'active' ? existing.timestamp : '') ||
      fallbackTime
    put(key, {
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

  if (input.batchDone && !input.hasMore && activeKeys.size) {
    const kept = rows.filter((row) => !activeKeys.has(row.key))
    rows.length = 0
    positions.clear()
    for (const row of kept) put(row.key, row)
    activeKeys.clear()
  }
  return previous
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
  'rank' | 'contestant' | 'total' | `problem:${string}`

export type BatchScoreboardSortDir = 'asc' | 'desc'

export function defaultSortDirection(
  key: BatchScoreboardSortKey,
): BatchScoreboardSortDir {
  if (key === 'rank' || key === 'contestant') return 'asc'
  return 'desc'
}
