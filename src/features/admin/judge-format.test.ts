import { AxiosError } from 'axios'
import { describe, expect, it } from 'vitest'
import {
  elapsedSecondsBetween,
  extractApiErrorCode,
  formatBytes,
  formatCompactDuration,
  formatCpuList,
  isRetryableTerminateError,
} from './judge-format'

describe('judge-format', () => {
  it('collapses contiguous CPU numbers while keeping isolated indices distinct', () => {
    expect(formatCpuList([])).toBe('—')
    expect(formatCpuList([3, 1, 2, 0, 8, 9, 2])).toBe('0–3, 8–9')
    expect(formatCpuList([0, 2, 4])).toBe('0, 2, 4')
    expect(formatCpuList([7])).toBe('7')
  })

  it('formats byte limits concisely and hides unset or non-positive values', () => {
    expect(formatBytes(undefined)).toBe('')
    expect(formatBytes(null)).toBe('')
    expect(formatBytes(0)).toBe('')
    expect(formatBytes(-512)).toBe('')
    expect(formatBytes(512)).toBe('512 B')
    expect(formatBytes(256 * 1024 * 1024)).toBe('256 MiB')
    expect(formatBytes(1.5 * 1024 * 1024 * 1024)).toBe('1.5 GiB')
  })

  it('computes elapsed seconds and compact durations safely', () => {
    expect(
      elapsedSecondsBetween('2026-12-07T10:00:00Z', '2026-12-07T10:02:05Z'),
    ).toBe(125)
    expect(
      elapsedSecondsBetween('2026-12-07T10:05:00Z', '2026-12-07T10:00:00Z'),
    ).toBe(0)
    expect(elapsedSecondsBetween('not-a-date', '2026-12-07T10:00:00Z')).toBeNull()

    expect(formatCompactDuration(null)).toBe('—')
    expect(formatCompactDuration(14)).toBe('14s')
    expect(formatCompactDuration(125)).toBe('2m 5s')
    expect(formatCompactDuration(120)).toBe('2m')
    expect(formatCompactDuration(3660)).toBe('1h 1m')
    expect(formatCompactDuration(90000)).toBe('1d 1h')
  })

  it('extracts API error codes and identifies retryable termination failures', () => {
    const conflict = new AxiosError(
      'conflict',
      'ERR_BAD_REQUEST',
      undefined,
      undefined,
      {
        status: 409,
        statusText: 'Conflict',
        headers: {},
        config: {} as never,
        data: { error: { code: 'judge_job_not_active' } },
      },
    )
    expect(extractApiErrorCode(conflict)).toBe('judge_job_not_active')
    expect(isRetryableTerminateError(conflict)).toBe(false)

    const unavailable = new AxiosError(
      'unavailable',
      'ERR_BAD_RESPONSE',
      undefined,
      undefined,
      {
        status: 503,
        statusText: 'Service Unavailable',
        headers: {},
        config: {} as never,
        data: { error: { code: 'judge_unavailable' } },
      },
    )
    expect(extractApiErrorCode(unavailable)).toBe('judge_unavailable')
    expect(isRetryableTerminateError(unavailable)).toBe(true)

    const timeout = new AxiosError('timeout', 'ECONNABORTED')
    expect(isRetryableTerminateError(timeout)).toBe(true)
  })
})
