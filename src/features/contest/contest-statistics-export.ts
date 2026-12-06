import type { XlsxCellValue, XlsxSheet } from '../../shared/export/xlsx'
import type { ContestStatistics } from './types'

function percentToRatio(value: number): number {
  return Number.isFinite(value) ? value / 100 : 0
}

export function buildContestStatisticsSheets(
  stats: ContestStatistics,
): XlsxSheet[] {
  const s = stats.summary

  const summarySheet: XlsxSheet = {
    name: '比赛概览',
    headers: ['指标', '数值'],
    rows: [
      ['比赛名称', stats.contestName],
      ['赛制', stats.format.toUpperCase()],
      ['数据来源', stats.source === 'batch' ? '批量测评' : '正式榜单'],
      ...(stats.batchId ? [['批量测评 ID', stats.batchId]] : []),
      ['统计生成时间', stats.generatedAt],
      ['参赛 / 参测人数', s.contestantCount],
      ['题目数', s.problemCount],
      ['总分满分', s.maxTotalScore],
      ['平均分', s.averageScore],
      ['标准差', s.stdDev],
      ['最高分', s.highestScore],
      ['最低分', s.lowestScore],
      ['P25 分位', s.p25],
      ['中位数 (P50)', s.p50],
      ['P75 分位', s.p75],
      ['P90 分位', s.p90],
      ['满分人数', s.fullScoreCount],
      ['非零分人数', s.nonZeroCount],
    ],
  }

  const contestantSheet: XlsxSheet = {
    name: '选手得分明细',
    headers: [
      '排名',
      '选手',
      '总分',
      '通过题数',
      '罚时(分钟)',
      '总耗时(ms)',
      ...stats.problems.map((p) => `${p.label} 得分`),
    ],
    rows: stats.contestants.map((row) => {
      const cellMap = new Map(row.problems.map((cell) => [cell.label, cell]))
      const problemCells: XlsxCellValue[] = stats.problems.map((p) => {
        const cell = cellMap.get(p.label)
        if (!cell) return ''
        if (cell.frozen) return '封榜'
        return cell.score
      })
      return [
        row.rank,
        row.displayName,
        row.totalScore,
        row.solvedCount,
        row.penaltyMinutes,
        row.runtimeMs,
        ...problemCells,
      ]
    }),
  }

  const problemSheet: XlsxSheet = {
    name: '分题统计',
    headers: [
      '题号',
      '题目 Slug',
      '满分',
      '有效提交/参测数',
      '通过/满分人数',
      '得分人数(>0)',
      '平均分',
      '中位数',
      '最高分',
      '最低分',
      '通过率',
      '非零分率',
    ],
    rows: stats.problems.map((p) => [
      p.label,
      p.problemSlug ?? '',
      p.maxScore,
      p.submittedCount,
      p.solvedCount,
      p.nonZeroCount,
      p.averageScore,
      p.medianScore,
      p.highestScore,
      p.lowestScore,
      { value: percentToRatio(p.solveRate), format: 'percent' as const },
      { value: percentToRatio(p.nonZeroRate), format: 'percent' as const },
    ]),
  }

  const prefixSuffixRows: XlsxCellValue[][] = []
  for (const pt of stats.totalPrefixSuffix) {
    prefixSuffixRows.push([
      '总分',
      pt.score,
      pt.count,
      { value: percentToRatio(pt.percent), format: 'percent' as const },
      pt.prefixCount,
      { value: percentToRatio(pt.prefixPercent), format: 'percent' as const },
      pt.suffixCount,
      { value: percentToRatio(pt.suffixPercent), format: 'percent' as const },
    ])
  }
  for (const problem of stats.problems) {
    for (const pt of problem.prefixSuffix) {
      prefixSuffixRows.push([
        problem.label,
        pt.score,
        pt.count,
        { value: percentToRatio(pt.percent), format: 'percent' as const },
        pt.prefixCount,
        { value: percentToRatio(pt.prefixPercent), format: 'percent' as const },
        pt.suffixCount,
        { value: percentToRatio(pt.suffixPercent), format: 'percent' as const },
      ])
    }
  }

  const prefixSuffixSheet: XlsxSheet = {
    name: '前后缀和',
    headers: [
      '统计对象',
      '分数',
      '人数',
      '占比',
      '前缀和人数(<=分)',
      '前缀和比例(<=分)',
      '后缀和人数(>=分)',
      '后缀和比例(>=分)',
    ],
    rows: prefixSuffixRows,
  }

  const bucketRows: XlsxCellValue[][] = []
  for (const b of stats.totalBuckets) {
    bucketRows.push([
      '总分',
      b.label,
      b.minScore,
      b.maxScore,
      b.count,
      { value: percentToRatio(b.percent), format: 'percent' as const },
      b.prefixCount,
      { value: percentToRatio(b.prefixPercent), format: 'percent' as const },
      b.suffixCount,
      { value: percentToRatio(b.suffixPercent), format: 'percent' as const },
    ])
  }
  for (const problem of stats.problems) {
    for (const b of problem.buckets) {
      bucketRows.push([
        problem.label,
        b.label,
        b.minScore,
        b.maxScore,
        b.count,
        { value: percentToRatio(b.percent), format: 'percent' as const },
        b.prefixCount,
        { value: percentToRatio(b.prefixPercent), format: 'percent' as const },
        b.suffixCount,
        { value: percentToRatio(b.suffixPercent), format: 'percent' as const },
      ])
    }
  }

  const bucketSheet: XlsxSheet = {
    name: '分段前后缀和',
    headers: [
      '统计对象',
      '分数段',
      '下界',
      '上界',
      '人数',
      '占比',
      '前缀和人数',
      '前缀和比例',
      '后缀和人数',
      '后缀和比例',
    ],
    rows: bucketRows,
  }

  const sheets: XlsxSheet[] = [
    summarySheet,
    contestantSheet,
    problemSheet,
    prefixSuffixSheet,
    bucketSheet,
  ]

  if (stats.languages.length > 0) {
    const totalLangSubs = stats.languages.reduce(
      (acc, l) => acc + l.submissionCount,
      0,
    )
    sheets.push({
      name: '语言分布',
      headers: ['语言', '提交数', '提交占比', '通过数', '通过率', '平均分'],
      rows: stats.languages.map((l) => [
        l.language,
        l.submissionCount,
        {
          value: totalLangSubs > 0 ? l.submissionCount / totalLangSubs : 0,
          format: 'percent' as const,
        },
        l.acceptedCount,
        {
          value: l.submissionCount > 0 ? l.acceptedCount / l.submissionCount : 0,
          format: 'percent' as const,
        },
        l.averageScore,
      ]),
    })
  }

  return sheets
}
