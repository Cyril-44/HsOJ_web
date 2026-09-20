import type { ProblemDifficulty, ProblemStats } from './types'

/** 标签字典契约限制（openapi：maxLength 32、maxItems 16）。 */
export const TAG_MAX_LENGTH = 32
export const TAG_MAX_COUNT = 16

/** 题目难度枚举顺序（与编辑页下拉一致；unrated 为缺省值）。 */
export const PROBLEM_DIFFICULTIES: ProblemDifficulty[] = [
  'unrated',
  'easy',
  'medium',
  'hard',
]

export function difficultyLabelKey(value: ProblemDifficulty): string {
  return `problem.difficultyValue.${value}`
}

/**
 * 归一化用户输入的标签名：折叠连续空白、去首尾空白、截断到最大长度。
 * 归一化后为空串视为无效输入。
 */
export function normalizeTagInput(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim().slice(0, TAG_MAX_LENGTH)
}

/**
 * 通过率展示：无统计或零提交显示 —；不足 1% 但大于 0 显示 <1%，
 * 其余四舍五入到整数百分比。
 */
export function acceptancePercent(stats: ProblemStats | undefined): string {
  if (!stats || stats.submissionCount <= 0) return '—'
  const percent = (stats.acceptedCount / stats.submissionCount) * 100
  if (percent > 0 && percent < 1) return '<1%'
  return `${Math.round(percent)}%`
}
