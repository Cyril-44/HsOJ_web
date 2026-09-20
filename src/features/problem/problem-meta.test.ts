import { describe, expect, it } from 'vitest'
import {
  acceptancePercent,
  difficultyLabelKey,
  normalizeTagInput,
  PROBLEM_DIFFICULTIES,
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

describe('difficultyLabelKey', () => {
  it('覆盖全部难度枚举并指向词条路径', () => {
    expect(PROBLEM_DIFFICULTIES).toEqual([
      'unrated',
      'easy',
      'medium',
      'hard',
    ])
    for (const value of PROBLEM_DIFFICULTIES)
      expect(difficultyLabelKey(value)).toBe(`problem.difficultyValue.${value}`)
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
    expect(
      acceptancePercent({ submissionCount: 3, acceptedCount: 2 }),
    ).toBe('67%')
    expect(
      acceptancePercent({ submissionCount: 100, acceptedCount: 100 }),
    ).toBe('100%')
    expect(
      acceptancePercent({ submissionCount: 100, acceptedCount: 0 }),
    ).toBe('0%')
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
