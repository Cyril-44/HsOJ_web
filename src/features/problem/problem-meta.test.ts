import { describe, expect, it } from 'vitest'
import {
  acceptancePercent,
  difficultyBadge,
  isUnratedDifficulty,
  normalizeTagInput,
  DIFFICULTY_MIN,
  TAG_MAX_COUNT,
  TAG_MAX_LENGTH,
} from './problem-meta'

describe('normalizeTagInput', () => {
  it('折叠连续空白并去首尾空白', () => {
    expect(normalizeTagInput('  动态   规划  ')).toBe('动态 规划')
    expect(normalizeTagInput('\tdp\n')).toBe('dp')
  })

  it('截断到契约最大长度', () => {
    expect(normalizeTagInput('a'.repeat(50))).toHaveLength(TAG_MAX_LENGTH)
  })

  it('仅空白的输入归一化为空串', () => {
    expect(normalizeTagInput('   ')).toBe('')
  })
})

describe('difficulty 整数语义', () => {
  it('DIFFICULTY_MIN 为 0（未评级）', () => {
    expect(DIFFICULTY_MIN).toBe(0)
  })

  it('0/缺省/负数均视为未评级', () => {
    expect(isUnratedDifficulty(undefined)).toBe(true)
    expect(isUnratedDifficulty(null)).toBe(true)
    expect(isUnratedDifficulty(0)).toBe(true)
    expect(isUnratedDifficulty(-1)).toBe(true)
    expect(isUnratedDifficulty(3)).toBe(false)
  })

  it('徽标文案：有值显示数字，未评级为空串', () => {
    expect(difficultyBadge(4)).toBe('4')
    expect(difficultyBadge(1)).toBe('1')
    expect(difficultyBadge(0)).toBe('')
    expect(difficultyBadge(undefined)).toBe('')
  })
})

describe('acceptancePercent', () => {
  it('无统计或零提交显示占位符', () => {
    expect(acceptancePercent(undefined)).toBe('—')
    expect(
      acceptancePercent({ submissionCount: 0, acceptedCount: 0 }),
    ).toBe('—')
  })

  it('常规比例四舍五入到整数', () => {
    expect(
      acceptancePercent({ submissionCount: 100, acceptedCount: 63 }),
    ).toBe('63%')
    expect(acceptancePercent({ submissionCount: 3, acceptedCount: 2 })).toBe(
      '67%',
    )
    expect(
      acceptancePercent({ submissionCount: 100, acceptedCount: 100 }),
    ).toBe('100%')
    expect(acceptancePercent({ submissionCount: 100, acceptedCount: 0 })).toBe(
      '0%',
    )
  })

  it('大于 0 但不足 1% 显示 <1%', () => {
    expect(
      acceptancePercent({ submissionCount: 1000, acceptedCount: 1 }),
    ).toBe('<1%')
  })
})

describe('契约常量', () => {
  it('与 openapi 限制一致', () => {
    expect(TAG_MAX_LENGTH).toBe(32)
    expect(TAG_MAX_COUNT).toBe(16)
  })
})
