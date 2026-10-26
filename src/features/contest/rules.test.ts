import { describe, expect, it } from 'vitest'
import { contestDefaults, contestProblemPath } from './rules'

describe('contest defaults and scoped navigation', () => {
  it('uses zero freezing and penalties for Fully Open, CSP and NOI', () => {
    for (const format of ['fully_open', 'csp', 'noi'] as const)
      expect(contestDefaults(format)).toEqual({
        freezeMinutes: 0,
        penaltyMinutes: 0,
      })
  })
  it('preserves competitive presets for ACM and CF', () => {
    for (const format of ['acm', 'cf'] as const)
      expect(contestDefaults(format)).toEqual({
        freezeMinutes: 60,
        penaltyMinutes: 20,
      })
  })
  it('keeps statements and submissions inside the specified contest', () => {
    expect(contestProblemPath('contest-id', 'A B')).toBe(
      '/contests/contest-id/problems/A%20B',
    )
    expect(contestProblemPath('contest-id', 'A', true)).toBe(
      '/contests/contest-id/problems/A/submit',
    )
  })
})
