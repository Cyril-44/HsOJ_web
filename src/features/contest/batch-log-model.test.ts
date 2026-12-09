import { describe, expect, it } from 'vitest'
import {
  computeCompetitionRanks,
  createBatchLogLedger,
  ledgerRows,
  reconcileBatchLogLedger,
  sortScoreboardRows,
  type BatchScoreboardRow,
} from './batch-log-model'

describe('batch-log-model', () => {
  it('clears orphaned active rows after a terminated batch log cursor is drained', () => {
    const ledger = createBatchLogLedger()
    const activeLedger = reconcileBatchLogLedger(ledger, {
      logs: [
        {
          cursor: 1,
          kind: 'skipped',
          path: 'extra.txt',
          reason: 'unsupported_file',
          finishedAt: '2026-12-08T10:00:00Z',
        },
      ],
      activePrograms: [
        {
          contestant: 'Alice',
          label: 'tree',
          phase: 'judging',
          completed: 2,
          total: 10,
        },
      ],
      batchDone: false,
      hasMore: false,
    })

    const drainingLedger = reconcileBatchLogLedger(activeLedger, {
      logs: [],
      activePrograms: [],
      batchDone: true,
      hasMore: true,
    })
    expect(ledgerRows(drainingLedger).map((row) => row.kind)).toEqual([
      'skipped',
      'active',
    ])

    const drainedLedger = reconcileBatchLogLedger(drainingLedger, {
      logs: [
        {
          cursor: 2,
          kind: 'result',
          contestant: 'Bob',
          label: 'Apple',
          verdict: 'AC',
          score: 100,
          maxScore: 100,
          finishedAt: '2026-12-08T10:00:01Z',
        },
      ],
      activePrograms: [
        {
          contestant: 'Alice',
          label: 'tree',
          phase: 'judging',
          completed: 2,
          total: 10,
        },
      ],
      batchDone: true,
      hasMore: false,
    })
    expect(ledgerRows(drainedLedger).map((row) => row.kind)).toEqual([
      'skipped',
      'result',
    ])
  })

  it('reconciles active programs into the log and updates them in place on completion', () => {
    let ledger = createBatchLogLedger()
    ledger = reconcileBatchLogLedger(ledger, {
      logs: [
        {
          cursor: 1,
          kind: 'skipped',
          path: 'extra.txt',
          reason: 'unsupported_file',
          finishedAt: '2026-12-08T10:00:00Z',
        },
      ],
      activePrograms: [
        {
          contestant: 'Alice',
          label: 'tree',
          submissionId: 'sub-a',
          phase: 'judging',
          completed: 3,
          total: 10,
          startedAt: '2026-12-08T10:00:01Z',
        },
        {
          contestant: 'Bob',
          label: 'Apple',
          phase: 'compiling',
          completed: 0,
          total: 5,
          startedAt: '2026-12-08T10:00:02Z',
        },
      ],
      batchDone: false,
      hasMore: false,
    })

    let rows = ledgerRows(ledger)
    expect(rows.map((r) => [r.kind, r.key])).toEqual([
      ['skipped', 'skip:1'],
      ['active', 'prog:alice:tree'],
      ['active', 'prog:bob:apple'],
    ])

    // Alice finishes while Bob progresses; Alice stays at index 1 and updates in place.
    ledger = reconcileBatchLogLedger(ledger, {
      logs: [
        {
          cursor: 2,
          kind: 'result',
          contestant: 'Alice',
          label: 'tree',
          submissionId: 'sub-a',
          verdict: 'accepted',
          score: 100,
          maxScore: 100,
          finishedAt: '2026-12-08T10:00:05Z',
        },
      ],
      activePrograms: [
        {
          contestant: 'Alice',
          label: 'tree',
          submissionId: 'sub-a',
          phase: 'judging',
          completed: 10,
          total: 10,
        },
        {
          contestant: 'Bob',
          label: 'Apple',
          phase: 'judging',
          completed: 4,
          total: 5,
        },
      ],
      batchDone: false,
      hasMore: false,
    })

    rows = ledgerRows(ledger)
    expect(rows).toHaveLength(3)
    expect(rows[1]).toMatchObject({
      kind: 'result',
      contestant: 'Alice',
      verdict: 'accepted',
      score: 100,
      justCompleted: true,
    })
    expect(rows[2]).toMatchObject({
      kind: 'active',
      contestant: 'Bob',
      completed: 4,
      total: 5,
    })
  })

  it('computes competition ranks and sorts scoreboard rows by every header key', () => {
    const base: Array<Omit<BatchScoreboardRow, 'rank'>> = [
      {
        contestant: 'BJ-10',
        totalScore: 100,
        cells: [
          { label: 'tree', present: true, status: 'done', verdict: 'accepted', score: 100, maxScore: 100 },
          { label: 'Apple', present: false, status: 'missing', verdict: '', score: 0, maxScore: 0 },
        ],
      },
      {
        contestant: 'BJ-2',
        totalScore: 160,
        cells: [
          { label: 'tree', present: true, status: 'done', verdict: 'accepted', score: 100, maxScore: 100 },
          { label: 'Apple', present: true, status: 'done', verdict: 'wrong_answer', score: 60, maxScore: 100 },
        ],
      },
      {
        contestant: 'BJ-1',
        totalScore: 130,
        cells: [
          { label: 'tree', present: true, status: 'done', verdict: 'wrong_answer', score: 50, maxScore: 100 },
          { label: 'Apple', present: true, status: 'done', verdict: 'wrong_answer', score: 80, maxScore: 100 },
        ],
      },
    ]

    const ranked = computeCompetitionRanks(base)
    expect(ranked.map((r) => [r.contestant, r.rank])).toEqual([
      ['BJ-2', 1],
      ['BJ-1', 2],
      ['BJ-10', 3],
    ])

    expect(sortScoreboardRows(ranked, 'rank', 'desc').map((r) => r.contestant)).toEqual([
      'BJ-10',
      'BJ-1',
      'BJ-2',
    ])

    // Natural numeric-aware contestant sorting: BJ-1 < BJ-2 < BJ-10.
    expect(sortScoreboardRows(ranked, 'contestant', 'asc').map((r) => r.contestant)).toEqual([
      'BJ-1',
      'BJ-2',
      'BJ-10',
    ])

    // Problem column sorting keeps missing cells at the end even when ascending.
    expect(sortScoreboardRows(ranked, 'problem:Apple', 'asc').map((r) => r.contestant)).toEqual([
      'BJ-2',
      'BJ-1',
      'BJ-10',
    ])
    expect(sortScoreboardRows(ranked, 'problem:Apple', 'desc').map((r) => r.contestant)).toEqual([
      'BJ-1',
      'BJ-2',
      'BJ-10',
    ])
  })
})
