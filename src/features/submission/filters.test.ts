import { describe, expect, it } from 'vitest'
import {
  languageFilterOptions,
  statusFilterOptions,
  statusFilterShortLabel,
} from './filters'

const mockT = (key: string) => key

describe('submission filters helpers', () => {
  it('returns short status abbreviations for standard verdicts', () => {
    expect(statusFilterShortLabel('accepted', mockT)).toBe('AC')
    expect(statusFilterShortLabel('wrong_answer', mockT)).toBe('WA')
    expect(statusFilterShortLabel('time_limit_exceeded', mockT)).toBe('TLE')
    expect(statusFilterShortLabel('memory_limit_exceeded', mockT)).toBe('MLE')
    expect(statusFilterShortLabel('output_limit_exceeded', mockT)).toBe('OLE')
    expect(statusFilterShortLabel('runtime_error', mockT)).toBe('RE')
    expect(statusFilterShortLabel('compile_error', mockT)).toBe('CE')
    expect(statusFilterShortLabel('system_error', mockT)).toBe('SE')
    expect(statusFilterShortLabel('uke', mockT)).toBe('UKE')
    expect(statusFilterShortLabel('running', mockT)).toBe(
      'submission.statusOptions.running',
    )
  })

  it('builds status dropdown options preserving full i18n keys', () => {
    const opts = statusFilterOptions(mockT)
    expect(opts[0]).toEqual({
      value: 'accepted',
      label: 'submission.statusOptions.accepted',
    })
  })

  it('appends output_only option when absent from catalog', () => {
    const opts = languageFilterOptions(
      [{ language: 'cpp', version: '17', displayName: 'C++ 17' }],
      mockT,
    )
    expect(opts).toEqual([
      { value: 'cpp/17', label: 'C++ 17' },
      { value: 'output_only', label: 'outputAnswers.title' },
    ])
  })
})
