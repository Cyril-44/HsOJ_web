export type SubmissionSortField =
  | 'createdAt'
  | 'score'
  | 'totalTimeMs'
  | 'maxTimeMs'
  | 'peakMemoryKb'
  | 'codeBytes'
  | 'language'

export type SortDirection = 'asc' | 'desc'

export type SortRule = {
  field: SubmissionSortField
  direction: SortDirection
}

export const SUBMISSION_SORT_FIELDS: ReadonlyArray<{
  value: SubmissionSortField
  labelKey: string
}> = [
  { value: 'maxTimeMs', labelKey: 'submission.maxTime' },
  { value: 'totalTimeMs', labelKey: 'submission.totalTime' },
  { value: 'peakMemoryKb', labelKey: 'submission.peakMemory' },
  { value: 'codeBytes', labelKey: 'submission.codeLength' },
  { value: 'score', labelKey: 'submission.totalScore' },
  { value: 'language', labelKey: 'submission.languageFilter' },
  { value: 'createdAt', labelKey: 'submission.submittedAt' },
]

export function defaultDirectionForField(
  field: SubmissionSortField,
): SortDirection {
  return field === 'createdAt' || field === 'score' ? 'desc' : 'asc'
}

/**
 * 点击表头列排序：将该列设为第一关键字并重置其他关键字；
 * 若当前已按该列作为第一关键字排序，则在递增与递减之间切换；
 * 若切换回默认的「提交时间降序」单条规则，则归一化为空规则列表。
 */
export function toggleColumnSort(
  current: readonly SortRule[],
  field: SubmissionSortField,
): SortRule[] {
  if (current.length === 0) {
    if (field === 'createdAt') {
      return [{ field: 'createdAt', direction: 'asc' }]
    }
    return [{ field, direction: defaultDirectionForField(field) }]
  }
  if (current[0].field === field) {
    const nextDirection: SortDirection =
      current[0].direction === 'asc' ? 'desc' : 'asc'
    if (field === 'createdAt' && nextDirection === 'desc') {
      return []
    }
    return [{ field, direction: nextDirection }]
  }
  if (field === 'createdAt') {
    return []
  }
  return [{ field, direction: defaultDirectionForField(field) }]
}

export function columnSortState(
  rules: readonly SortRule[],
  field: SubmissionSortField,
): {
  active: boolean
  direction: SortDirection | null
  priority: number | null
} {
  if (rules.length === 0) {
    if (field === 'createdAt') {
      return { active: true, direction: 'desc', priority: 1 }
    }
    return { active: false, direction: null, priority: null }
  }
  const index = rules.findIndex((rule) => rule.field === field)
  if (index === -1) {
    return { active: false, direction: null, priority: null }
  }
  return {
    active: true,
    direction: rules[index].direction,
    priority: index + 1,
  }
}

export function serializeSortRules(rules: readonly SortRule[]): string {
  return rules.map((item) => `${item.field}:${item.direction}`).join(',')
}
