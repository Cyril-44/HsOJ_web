import { describe, expect, it } from 'vitest'
import { logDateRange } from './log-filters'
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
