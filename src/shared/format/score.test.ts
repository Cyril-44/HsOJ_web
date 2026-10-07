import { describe, expect, it } from 'vitest'
import { formatScore } from './score'

describe('formatScore', () => {
  it.each([
    [30, '30'],
    [100, '100'],
    [0.5, '0.5'],
    [33.335, '33.34'],
    [33.333, '33.33'],
    [66.666666, '66.67'],
    [0, '0'],
    [null, '0'],
    [undefined, '0'],
  ])('%p -> %p', (input, expected) => {
    expect(formatScore(input as number)).toBe(expected)
  })
})
