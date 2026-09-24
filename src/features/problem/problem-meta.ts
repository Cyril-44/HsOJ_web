import type { ProblemStats } from './types'

/** 标签字典契约限制（openapi：maxLength 32、maxItems 16）。 */
export const TAG_MAX_LENGTH = 32
export const TAG_MAX_COUNT = 16

/**
 * 难度为整数（越大越难；0/缺省 = 未评级）。TopCoder 题库约定 1..5：
 * Div2 1（最简）→ Div1 3（最难）。
 */
export const DIFFICULTY_MIN = 0

export function isUnratedDifficulty(value: number | undefined | null): boolean {
  return value === undefined || value === null || value <= DIFFICULTY_MIN
}

/** 列表/详情的难度徽标文案：数字，未评级显示占位文案键。 */
export function difficultyBadge(value: number | undefined | null): string {
  return isUnratedDifficulty(value) ? '' : String(value)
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
