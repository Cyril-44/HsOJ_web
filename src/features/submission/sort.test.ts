import { describe, expect, it } from 'vitest'
import {
  columnSortState,
  defaultDirectionForField,
  serializeSortRules,
  toggleColumnSort,
} from './sort'

describe('submission column & multi-key sort helpers', () => {
  it('defaults time/score descending and resource metrics ascending', () => {
    expect(defaultDirectionForField('createdAt')).toBe('desc')
    expect(defaultDirectionForField('score')).toBe('desc')
    expect(defaultDirectionForField('totalTimeMs')).toBe('asc')
    expect(defaultDirectionForField('maxTimeMs')).toBe('asc')
    expect(defaultDirectionForField('peakMemoryKb')).toBe('asc')
    expect(defaultDirectionForField('codeBytes')).toBe('asc')
    expect(defaultDirectionForField('language')).toBe('asc')
  })

  it('treats empty sort rules as createdAt desc by default', () => {
    expect(columnSortState([], 'createdAt')).toEqual({
      active: true,
      direction: 'desc',
      priority: 1,
    })
    expect(columnSortState([], 'totalTimeMs')).toEqual({
      active: false,
      direction: null,
      priority: null,
    })
  })

  it('toggles column sort direction and resets other sort keys', () => {
    // Clicking createdAt when empty switches to ascending
    expect(toggleColumnSort([], 'createdAt')).toEqual([
      { field: 'createdAt', direction: 'asc' },
    ])
    // Clicking createdAt again returns to default empty list (createdAt desc)
    expect(
      toggleColumnSort([{ field: 'createdAt', direction: 'asc' }], 'createdAt'),
    ).toEqual([])

    // Clicking a metric column sets it as primary asc
    const byTime = toggleColumnSort([], 'totalTimeMs')
    expect(byTime).toEqual([{ field: 'totalTimeMs', direction: 'asc' }])

    // Clicking same primary column toggles direction
    expect(toggleColumnSort(byTime, 'totalTimeMs')).toEqual([
      { field: 'totalTimeMs', direction: 'desc' },
    ])

    // Multi-key sort: clicking active primary column toggles it & resets secondary keys
    const multi = [
      { field: 'maxTimeMs' as const, direction: 'asc' as const },
      { field: 'peakMemoryKb' as const, direction: 'asc' as const },
    ]
    expect(toggleColumnSort(multi, 'maxTimeMs')).toEqual([
      { field: 'maxTimeMs', direction: 'desc' },
    ])

    // Clicking a different column (even a secondary one) resets to sole primary key
    expect(toggleColumnSort(multi, 'peakMemoryKb')).toEqual([
      { field: 'peakMemoryKb', direction: 'asc' },
    ])
    expect(toggleColumnSort(multi, 'score')).toEqual([
      { field: 'score', direction: 'desc' },
    ])
    expect(toggleColumnSort(multi, 'createdAt')).toEqual([])
  })

  it('serializes multi-key sort rules cleanly', () => {
    expect(
      serializeSortRules([
        { field: 'score', direction: 'desc' },
        { field: 'totalTimeMs', direction: 'asc' },
      ]),
    ).toBe('score:desc,totalTimeMs:asc')
    expect(serializeSortRules([])).toBe('')
  })
})
