import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { buildXlsxBytes } from '../../shared/export/xlsx'
import { buildProblemStatisticsSheets } from '../problem/problem-statistics-export'
import type { ProblemStatistics } from '../problem/types'
import { buildContestStatisticsSheets } from './contest-statistics-export'
import type { ContestStatistics } from './types'

describe('contest statistics excel builder', () => {
  it('builds complete contest statistics workbook sheets with 0..1 Excel ratios', async () => {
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
          solveRate: 100,
          nonZeroRate: 100,
          prefixSuffix: [
            {
              score: 100,
              count: 2,
              percent: 100,
              prefixCount: 2,
              prefixPercent: 100,
              suffixCount: 2,
              suffixPercent: 100,
            },
          ],
          buckets: [
            {
              key: '100',
              label: '100',
              minScore: 100,
              maxScore: 100,
              count: 2,
              percent: 100,
              prefixCount: 2,
              prefixPercent: 100,
              suffixCount: 2,
              suffixPercent: 100,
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
          solveRate: 50,
          nonZeroRate: 50,
          prefixSuffix: [
            {
              score: 0,
              count: 1,
              percent: 50,
              prefixCount: 1,
              prefixPercent: 50,
              suffixCount: 2,
              suffixPercent: 100,
            },
            {
              score: 100,
              count: 1,
              percent: 50,
              prefixCount: 2,
              prefixPercent: 100,
              suffixCount: 1,
              suffixPercent: 50,
            },
          ],
          buckets: [
            {
              key: '0',
              label: '0',
              minScore: 0,
              maxScore: 0,
              count: 1,
              percent: 50,
              prefixCount: 1,
              prefixPercent: 50,
              suffixCount: 2,
              suffixPercent: 100,
            },
          ],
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
          percent: 50,
          prefixCount: 1,
          prefixPercent: 50,
          suffixCount: 2,
          suffixPercent: 100,
        },
        {
          score: 200,
          count: 1,
          percent: 50,
          prefixCount: 2,
          prefixPercent: 100,
          suffixCount: 1,
          suffixPercent: 50,
        },
      ],
      totalBuckets: [
        {
          key: '100',
          label: '100',
          minScore: 100,
          maxScore: 100,
          count: 1,
          percent: 50,
          prefixCount: 1,
          prefixPercent: 50,
          suffixCount: 2,
          suffixPercent: 100,
        },
      ],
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
    expect(sheets[2]?.rows[1]?.[10]).toEqual({ value: 0.5, format: 'percent' })
    expect(sheets[2]?.rows[1]?.[11]).toEqual({ value: 0.5, format: 'percent' })
    expect(sheets[3]?.rows).toHaveLength(5)
    expect(sheets[3]?.rows[0]?.[3]).toEqual({ value: 0.5, format: 'percent' })
    expect(sheets[3]?.rows[0]?.[5]).toEqual({ value: 0.5, format: 'percent' })
    expect(sheets[3]?.rows[0]?.[7]).toEqual({ value: 1, format: 'percent' })
    expect(sheets[4]?.rows[0]?.[5]).toEqual({ value: 0.5, format: 'percent' })
    expect(sheets[5]?.rows[0]?.[4]).toEqual({ value: 0.75, format: 'percent' })

    const bytes = await buildXlsxBytes(sheets)
    expect(bytes.byteLength).toBeGreaterThan(1000)

    const zip = await JSZip.loadAsync(bytes)
    const sheet4Xml = await zip.file('xl/worksheets/sheet4.xml')!.async('text')
    expect(sheet4Xml).toContain('<v>0.5</v>')
    expect(sheet4Xml).not.toContain('<v>50</v>')
  })

  it('normalizes problem statistics 0..100 rates for Excel percent cells', () => {
    const stats: ProblemStatistics = {
      problemId: 'p1',
      problemSlug: 'demo',
      generatedAt: '2026-12-06T00:00:00Z',
      summary: {
        submissionCount: 10,
        acceptedCount: 6,
        acceptanceRate: 60,
        attemptedUsers: 4,
        solvedUsers: 3,
        userSolveRate: 75,
        averageScore: 70,
        medianScore: 80,
        maxPossibleScore: 100,
      },
      acceptedRuntime: {
        count: 6,
        min: 10,
        median: 20,
        p90: 30,
        max: 40,
        average: 22,
      },
      acceptedMemory: {
        count: 6,
        min: 1024,
        median: 2048,
        p90: 4096,
        max: 8192,
        average: 2560,
      },
      scoreBuckets: [
        {
          key: '0',
          label: '0%',
          minPercent: 0,
          maxPercent: 0,
          submissionCount: 4,
          userBestCount: 1,
        },
        {
          key: '100',
          label: '100%',
          minPercent: 100,
          maxPercent: 100,
          submissionCount: 6,
          userBestCount: 3,
        },
      ],
      exactScores: [
        { score: 0, submissionCount: 4, userBestCount: 1 },
        { score: 100, submissionCount: 6, userBestCount: 3 },
      ],
      languages: [
        {
          language: 'cpp17',
          submissionCount: 10,
          acceptedCount: 6,
          averageScore: 70,
        },
      ],
      verdicts: [
        { verdictCode: 'AC', count: 6 },
        { verdictCode: 'WA', count: 4 },
      ],
    }

    const sheets = buildProblemStatisticsSheets(stats, 'Demo Problem')
    expect(sheets[0]?.rows[5]).toEqual([
      '提交通过率',
      { value: 0.6, format: 'percent' },
    ])
    expect(sheets[0]?.rows[8]).toEqual([
      '人数通过率',
      { value: 0.75, format: 'percent' },
    ])
    expect(sheets[1]?.rows[1]?.[2]).toEqual({ value: 0.6, format: 'percent' })
    expect(sheets[3]?.rows[0]?.[4]).toEqual({ value: 0.6, format: 'percent' })
    expect(sheets[4]?.rows[0]?.[2]).toEqual({ value: 0.6, format: 'percent' })
  })
})
