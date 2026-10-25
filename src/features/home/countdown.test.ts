import { describe, expect, it } from 'vitest'
import { calendarDaysUntil } from './countdown'

describe('calendar countdown', () => {
  it('uses local calendar days, including today and elapsed events', () => {
    const now = new Date(2026, 9, 24, 23, 59, 59)
    expect(calendarDaysUntil('2026-10-25', now)).toBe(1)
    expect(calendarDaysUntil('2026-10-24', now)).toBe(0)
    expect(calendarDaysUntil('2026-10-23', now)).toBe(-1)
  })
  it('handles leap days and dates across year boundaries', () => {
    expect(calendarDaysUntil('2028-03-01', new Date(2028, 1, 28, 12))).toBe(2)
    expect(calendarDaysUntil('2027-01-01', new Date(2026, 11, 31, 12))).toBe(1)
  })
  it.each([
    '2026-02-30',
    '2026-13-01',
    '0000-01-01',
    '',
    'not a date',
    '2026-10-25T00:00:00Z',
  ])('rejects invalid date %s', (date) => {
    expect(calendarDaysUntil(date)).toBeNull()
  })
})
