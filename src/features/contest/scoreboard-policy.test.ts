import { describe, expect, it } from 'vitest'
import {
  formatPenaltyMinutes,
  formatSubmissionUsage,
  scoreboardPolicy,
} from './scoreboard-policy'

const timing = {
  startsAt: '2026-01-01T08:00:00Z',
  endsAt: '2026-01-01T13:00:00Z',
}

describe('scoreboardPolicy', () => {
  it('fully_open：全程实时榜，赛后停止轮询', () => {
    const during = scoreboardPolicy('fully_open', timing, {
      now: new Date('2026-01-01T10:00:00Z'),
    })
    expect(during).toMatchObject({ visibility: 'live', refreshIntervalMs: 15_000 })
    const after = scoreboardPolicy('fully_open', timing, {
      now: new Date('2026-01-01T14:00:00Z'),
    })
    expect(after.refreshIntervalMs).toBeNull()
  })

  it('csp：参赛者赛后放榜，管理者始终实时查看', () => {
    const during = scoreboardPolicy('csp', timing, {
      now: new Date('2026-01-01T10:00:00Z'),
    })
    expect(during).toMatchObject({ visibility: 'hidden-until-end', refreshIntervalMs: null })
    const asManager = scoreboardPolicy('csp', timing, {
      now: new Date('2026-01-01T10:00:00Z'),
      isManager: true,
    })
    expect(asManager).toMatchObject({ visibility: 'live', refreshIntervalMs: 60_000 })
    const after = scoreboardPolicy('csp', timing, {
      now: new Date('2026-01-01T14:00:00Z'),
    })
    expect(after.visibility).toBe('live')
  })

  it('noi：参赛者仅看自己，管理员实时榜', () => {
    const during = scoreboardPolicy('noi', timing, {
      now: new Date('2026-01-01T10:00:00Z'),
    })
    expect(during.visibility).toBe('own-only')
    const asManager = scoreboardPolicy('noi', timing, {
      now: new Date('2026-01-01T10:00:00Z'),
      isManager: true,
    })
    expect(asManager.visibility).toBe('live')
  })

  it('acm：封榜窗口内暂停轮询，管理员照常实时', () => {
    const acmTiming = { ...timing, freezeMinutes: 60 }
    const beforeFreeze = scoreboardPolicy('acm', acmTiming, {
      now: new Date('2026-01-01T11:30:00Z'),
    })
    expect(beforeFreeze).toMatchObject({ isFrozen: false, refreshIntervalMs: 30_000 })
    const inFreeze = scoreboardPolicy('acm', acmTiming, {
      now: new Date('2026-01-01T12:30:00Z'),
    })
    expect(inFreeze).toMatchObject({ isFrozen: true, refreshIntervalMs: null })
    const managerInFreeze = scoreboardPolicy('acm', acmTiming, {
      now: new Date('2026-01-01T12:30:00Z'),
      isManager: true,
    })
    expect(managerInFreeze).toMatchObject({ isFrozen: true, refreshIntervalMs: 30_000 })
    const afterEnd = scoreboardPolicy('acm', acmTiming, {
      now: new Date('2026-01-01T13:30:00Z'),
    })
    expect(afterEnd.isFrozen).toBe(false)
  })
})

describe('格式化', () => {
  it('罚时格式化', () => {
    expect(formatPenaltyMinutes(0)).toBe('0:00')
    expect(formatPenaltyMinutes(65)).toBe('1:05')
    expect(formatPenaltyMinutes(-3)).toBe('0:00')
  })

  it('NOI 提交次数', () => {
    expect(formatSubmissionUsage(3, 10)).toBe('3/10')
    expect(formatSubmissionUsage(12, 10)).toBe('10/10')
    expect(formatSubmissionUsage(5, undefined)).toBe('5/∞')
  })
})
