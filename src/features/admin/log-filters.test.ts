import { describe, expect, it } from 'vitest'
import { logDateRange, parseStatusCodesFilter } from './log-filters'
describe('log date filters', () => {
  it('includes the full end calendar day and leaves an empty side open', () => {
    const range = logDateRange('2026-10-24', '2026-10-25')!
    expect(new Date(range.from!).getDate()).toBe(24)
    expect(new Date(range.to!).getDate()).toBe(26)
    expect(logDateRange('', '2026-10-25')?.from).toBeUndefined()
    expect(logDateRange('2026-10-25', '2026-10-25')).not.toBeNull()
  })
  it('rejects reversed or invalid dates without broadening the filter', () => {
    expect(logDateRange('2026-10-27', '2026-10-25')).toBeNull()
    expect(logDateRange('invalid', '')).toBeNull()
  })
})

describe('log status code filters', () => {
  it('normalizes and deduplicates valid codes and status classes', () => {
    expect(parseStatusCodesFilter([' 200 ', '4XX', '404', '4xx', '200'])).toEqual(
      ['200', '4xx', '404'],
    )
    expect(parseStatusCodesFilter([])).toEqual([])
  })

  it('rejects out-of-range or malformed status values', () => {
    for (const invalid of ['99', '600', '0200', '6xx', 'abc', '+200']) {
      expect(parseStatusCodesFilter([invalid])).toBeNull()
    }
  })
})
