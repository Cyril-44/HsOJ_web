import { describe, expect, it } from 'vitest'
import { buildXlsxBytes } from '../../shared/export/xlsx'
import { buildContestStatisticsSheets } from './contest-statistics-export'
import type { ContestStatistics } from './types'

describe('contest statistics excel builder', () => {
  it('builds complete contest statistics workbook sheets', async () => {
    const stats: ContestStatistics = {
      contestId: 'c1',
      contestName: 'CSP 模拟赛',
      format: 'noi',
      source: 'batch',
      batchId: 'b1',
      batchStatus: 'done',
      generatedAt: '2026-12-05T12:00:00Z',
      summary: {
        contestantCount: 2,
        problemCount: 2,
        maxTotalScore: 200,
        averageScore: 150,
        medianScore: 150,
        highestScore: 200,
        lowestScore: 100,
        stdDev: 50,
        fullScoreCount: 1,
        nonZeroCount: 2,
        p25: 100,
        p50: 150,
        p75: 200,
        p90: 200,
      },
      problems: [
        {
          label: 'A',
          problemSlug: 'p-a',
          maxScore: 100,
          submittedCount: 2,
          solvedCount: 2,
          fullScoreCount: 2,
          nonZeroCount: 2,
          averageScore: 100,
          medianScore: 100,
          highestScore: 100,
          lowestScore: 100,
          solveRate: 1,
          nonZeroRate: 1,
          prefixSuffix: [
            {
              score: 100,
              count: 2,
              percent: 1,
              prefixCount: 2,
              prefixPercent: 1,
              suffixCount: 2,
              suffixPercent: 1,
            },
          ],
          buckets: [
            {
              key: '100',
              label: '100',
              minScore: 100,
              maxScore: 100,
              count: 2,
              percent: 1,
              prefixCount: 2,
              prefixPercent: 1,
              suffixCount: 2,
              suffixPercent: 1,
            },
          ],
        },
        {
          label: 'B',
          problemSlug: 'p-b',
          maxScore: 100,
          submittedCount: 2,
          solvedCount: 1,
          fullScoreCount: 1,
          nonZeroCount: 1,
          averageScore: 50,
          medianScore: 50,
          highestScore: 100,
          lowestScore: 0,
          solveRate: 0.5,
          nonZeroRate: 0.5,
          prefixSuffix: [
            {
              score: 0,
              count: 1,
              percent: 0.5,
              prefixCount: 1,
              prefixPercent: 0.5,
              suffixCount: 2,
              suffixPercent: 1,
            },
            {
              score: 100,
              count: 1,
              percent: 0.5,
              prefixCount: 2,
              prefixPercent: 1,
              suffixCount: 1,
              suffixPercent: 0.5,
            },
          ],
          buckets: [],
        },
      ],
      contestants: [
        {
          rank: 1,
          contestantKey: 'alice',
          displayName: 'Alice',
          totalScore: 200,
          solvedCount: 2,
          penaltyMinutes: 0,
          runtimeMs: 120,
          problems: [
            { label: 'A', score: 100, maxScore: 100, isSolved: true },
            { label: 'B', score: 100, maxScore: 100, isSolved: true },
          ],
        },
        {
          rank: 2,
          contestantKey: 'bob',
          displayName: 'Bob',
          totalScore: 100,
          solvedCount: 1,
          penaltyMinutes: 0,
          runtimeMs: 80,
          problems: [
            { label: 'A', score: 100, maxScore: 100, isSolved: true },
            { label: 'B', score: 0, maxScore: 100, isSolved: false },
          ],
        },
      ],
      totalPrefixSuffix: [
        {
          score: 100,
          count: 1,
          percent: 0.5,
          prefixCount: 1,
          prefixPercent: 0.5,
          suffixCount: 2,
          suffixPercent: 1,
        },
        {
          score: 200,
          count: 1,
          percent: 0.5,
          prefixCount: 2,
          prefixPercent: 1,
          suffixCount: 1,
          suffixPercent: 0.5,
        },
      ],
      totalBuckets: [],
      languages: [
        {
          language: 'cpp17',
          submissionCount: 4,
          acceptedCount: 3,
          averageScore: 75,
        },
      ],
    }

    const sheets = buildContestStatisticsSheets(stats)
    expect(sheets.map((s) => s.name)).toEqual([
      '比赛概览',
      '选手得分明细',
      '分题统计',
      '前后缀和',
      '分段前后缀和',
      '语言分布',
    ])
    expect(sheets[1]?.headers).toEqual([
      '排名',
      '选手',
      '总分',
      '通过题数',
      '罚时(分钟)',
      '总耗时(ms)',
      'A 得分',
      'B 得分',
    ])
    expect(sheets[3]?.rows).toHaveLength(5)
    const bytes = await buildXlsxBytes(sheets)
    expect(bytes.byteLength).toBeGreaterThan(1000)
  })
})
