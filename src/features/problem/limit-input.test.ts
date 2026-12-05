import { describe, expect, it } from 'vitest'
import {
  parseLimitInput,
  parseMemoryLimitInput,
  parseTimeLimitInput,
} from './limit-input'

describe('limit-input', () => {
  it('handles blank and plain integers', () => {
    expect(parseTimeLimitInput('')).toBeUndefined()
    expect(parseTimeLimitInput('   ')).toBeUndefined()
    expect(parseMemoryLimitInput('')).toBeUndefined()
    expect(parseTimeLimitInput('1000')).toBe(1000)
    expect(parseTimeLimitInput('120000')).toBe(120000)
    expect(parseMemoryLimitInput('262144')).toBe(262144)
    expect(parseLimitInput('2000', 'time')).toBe(2000)
    expect(parseLimitInput('65536', 'memory')).toBe(65536)
  })

  it('converts time shorthands into milliseconds', () => {
    expect(parseTimeLimitInput('1.5s')).toBe(1500)
    expect(parseTimeLimitInput('0.5 s')).toBe(500)
    expect(parseTimeLimitInput('2S')).toBe(2000)
    expect(parseTimeLimitInput('1.25sec')).toBe(1250)
    expect(parseTimeLimitInput('2min')).toBe(120000)
    expect(parseTimeLimitInput('1.5m')).toBe(90000)
    expect(parseTimeLimitInput('500ms')).toBe(500)
    expect(parseTimeLimitInput('250 msec')).toBe(250)
  })

  it('converts memory shorthands into kilobytes', () => {
    expect(parseMemoryLimitInput('256M')).toBe(262144)
    expect(parseMemoryLimitInput('512mb')).toBe(524288)
    expect(parseMemoryLimitInput('128 MiB')).toBe(131072)
    expect(parseMemoryLimitInput('128.5m')).toBe(131584)
    expect(parseMemoryLimitInput('0.5G')).toBe(524288)
    expect(parseMemoryLimitInput('1.5g')).toBe(1572864)
    expect(parseMemoryLimitInput('1.5G')).toBe(1572864)
    expect(parseMemoryLimitInput('2G')).toBe(2097152)
    expect(parseMemoryLimitInput('2GB')).toBe(2097152)
    expect(parseMemoryLimitInput('8G')).toBe(8388608)
    expect(parseMemoryLimitInput('2048k')).toBe(2048)
    expect(parseMemoryLimitInput('1024KiB')).toBe(1024)
  })

  it('rejects malformed or out-of-range inputs', () => {
    expect(parseTimeLimitInput('50ms')).toBeNull()
    expect(parseTimeLimitInput('0.05s')).toBeNull()
    expect(parseTimeLimitInput('1.5')).toBeNull()
    expect(parseTimeLimitInput('1.5ms')).toBeNull()
    expect(parseTimeLimitInput('-1s')).toBeNull()
    expect(parseTimeLimitInput('256M')).toBeNull()
    expect(parseTimeLimitInput('abc')).toBeNull()

    expect(parseMemoryLimitInput('512k')).toBeNull()
    expect(parseMemoryLimitInput('9G')).toBeNull()
    expect(parseMemoryLimitInput('12.5')).toBeNull()
    expect(parseMemoryLimitInput('1.5s')).toBeNull()
    expect(parseMemoryLimitInput('-256M')).toBeNull()
    expect(parseMemoryLimitInput('abc')).toBeNull()
  })
})
