import type { XlsxSheet } from '../../shared/export/xlsx'
import type { ProblemStatistics } from './types'

function percentToRatio(value: number): number {
  return Number.isFinite(value) ? value / 100 : 0
}

export function buildProblemStatisticsSheets(
  stats: ProblemStatistics,
  problemTitle?: string,
): XlsxSheet[] {
  const s = stats.summary
  const subTotal = s.submissionCount || 0
  const userTotal = s.attemptedUsers || 0

  const summarySheet: XlsxSheet = {
    name: '概览',
    headers: ['指标', '数值'],
    rows: [
      ['题目 Slug', stats.problemSlug],
      ...(problemTitle ? [['题目标题', problemTitle]] : []),
      ['统计生成时间', stats.generatedAt],
      ['总提交数', s.submissionCount],
      ['通过提交数', s.acceptedCount],
      [
        '提交通过率',
        { value: percentToRatio(s.acceptanceRate), format: 'percent' as const },
      ],
      ['尝试人数', s.attemptedUsers],
      ['通过人数', s.solvedUsers],
      [
        '人数通过率',
        { value: percentToRatio(s.userSolveRate), format: 'percent' as const },
      ],
      ['平均分', s.averageScore],
      ['中位数分', s.medianScore],
      ['满分', s.maxPossibleScore],
      ['AC 耗时样本数', stats.acceptedRuntime.count],
      ['AC 最快耗时 (ms)', stats.acceptedRuntime.min],
      ['AC 中位耗时 (ms)', stats.acceptedRuntime.median],
      ['AC P90 耗时 (ms)', stats.acceptedRuntime.p90],
      ['AC 最大耗时 (ms)', stats.acceptedRuntime.max],
      ['AC 内存样本数', stats.acceptedMemory.count],
      ['AC 最小内存 (KB)', stats.acceptedMemory.min],
      ['AC 中位内存 (KB)', stats.acceptedMemory.median],
      ['AC P90 内存 (KB)', stats.acceptedMemory.p90],
      ['AC 最大内存 (KB)', stats.acceptedMemory.max],
    ],
  }

  const bucketSheet: XlsxSheet = {
    name: '得分分段',
    headers: ['分段', '提交数', '提交占比', '用户最高分人数', '用户占比'],
    rows: stats.scoreBuckets.map((bucket) => [
      bucket.label,
      bucket.submissionCount,
      {
        value: subTotal > 0 ? bucket.submissionCount / subTotal : 0,
        format: 'percent' as const,
      },
      bucket.userBestCount,
      {
        value: userTotal > 0 ? bucket.userBestCount / userTotal : 0,
        format: 'percent' as const,
      },
    ]),
  }

  let prefixSub = 0
  let prefixUser = 0
  const exactRows = stats.exactScores.map((item) => {
    const suffixSub = Math.max(0, subTotal - prefixSub)
    const suffixUser = Math.max(0, userTotal - prefixUser)
    prefixSub += item.submissionCount
    prefixUser += item.userBestCount
    return [
      item.score,
      item.submissionCount,
      prefixSub,
      {
        value: subTotal > 0 ? prefixSub / subTotal : 0,
        format: 'percent' as const,
      },
      suffixSub,
      {
        value: subTotal > 0 ? suffixSub / subTotal : 0,
        format: 'percent' as const,
      },
      item.userBestCount,
      prefixUser,
      {
        value: userTotal > 0 ? prefixUser / userTotal : 0,
        format: 'percent' as const,
      },
      suffixUser,
      {
        value: userTotal > 0 ? suffixUser / userTotal : 0,
        format: 'percent' as const,
      },
    ]
  })

  const exactScoreSheet: XlsxSheet = {
    name: '精确分数与前后缀',
    headers: [
      '分数',
      '提交数',
      '提交前缀和(<=)',
      '提交前缀比例',
      '提交后缀和(>=)',
      '提交后缀比例',
      '用户最高分人数',
      '用户前缀和(<=)',
      '用户前缀比例',
      '用户后缀和(>=)',
      '用户后缀比例',
    ],
    rows: exactRows,
  }

  const languageSheet: XlsxSheet = {
    name: '语言分布',
    headers: ['语言', '提交数', '提交占比', '通过数', '通过率', '平均分'],
    rows: stats.languages.map((lang) => [
      lang.language,
      lang.submissionCount,
      {
        value: subTotal > 0 ? lang.submissionCount / subTotal : 0,
        format: 'percent' as const,
      },
      lang.acceptedCount,
      {
        value:
          lang.submissionCount > 0
            ? lang.acceptedCount / lang.submissionCount
            : 0,
        format: 'percent' as const,
      },
      lang.averageScore,
    ]),
  }

  const verdictSheet: XlsxSheet = {
    name: '评测结果分布',
    headers: ['结果', '提交数', '占比'],
    rows: stats.verdicts.map((v) => [
      v.verdictCode,
      v.count,
      {
        value: subTotal > 0 ? v.count / subTotal : 0,
        format: 'percent' as const,
      },
    ]),
  }

  return [
    summarySheet,
    bucketSheet,
    exactScoreSheet,
    languageSheet,
    verdictSheet,
  ]
}
