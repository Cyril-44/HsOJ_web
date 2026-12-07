import axios from 'axios'

/** Format assigned CPU indices with sorted contiguous range collapsing (e.g. "0–3, 8–9"). */
export function formatCpuList(cpus: readonly number[]): string {
  const unique = [...new Set(cpus.filter((n) => Number.isInteger(n) && n >= 0))].sort(
    (a, b) => a - b,
  )
  if (!unique.length) return '—'
  const parts: string[] = []
  let start = unique[0]!
  let prev = unique[0]!
  for (let i = 1; i < unique.length; i += 1) {
    const current = unique[i]!
    if (current === prev + 1) {
      prev = current
      continue
    }
    parts.push(start === prev ? `${start}` : `${start}–${prev}`)
    start = current
    prev = current
  }
  parts.push(start === prev ? `${start}` : `${start}–${prev}`)
  return parts.join(', ')
}

/** Format positive byte counts in compact binary units (empty string when unset/non-positive). */
export function formatBytes(bytes?: number | null): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) {
    return ''
  }
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB']
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  if (unit === 0) return `${Math.round(value)} B`
  const rounded = value.toFixed(1).replace(/\.0$/, '')
  return `${rounded} ${units[unit]}`
}

/** Parse ISO timestamps and return clamped non-negative whole seconds between them. */
export function elapsedSecondsBetween(
  fromIso: string,
  toIso?: string,
): number | null {
  const fromMs = Date.parse(fromIso)
  if (Number.isNaN(fromMs)) return null
  const toMs = toIso ? Date.parse(toIso) : Date.now()
  if (Number.isNaN(toMs)) return null
  return Math.max(0, Math.round((toMs - fromMs) / 1000))
}

/** Format a duration in seconds compactly (e.g. "12s", "4m 3s", "2h 15m", "3d 1h"). */
export function formatCompactDuration(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return '—'
  const whole = Math.round(seconds)
  if (whole < 60) return `${whole}s`
  const minutes = Math.floor(whole / 60)
  const remSeconds = whole % 60
  if (minutes < 60) {
    return remSeconds ? `${minutes}m ${remSeconds}s` : `${minutes}m`
  }
  const hours = Math.floor(minutes / 60)
  const remMinutes = minutes % 60
  if (hours < 24) {
    return remMinutes ? `${hours}h ${remMinutes}m` : `${hours}h`
  }
  const days = Math.floor(hours / 24)
  const remHours = hours % 24
  return remHours ? `${days}d ${remHours}h` : `${days}d`
}

/** Extract the backend error.code if present on an Axios or API error object. */
export function extractApiErrorCode(error: unknown): string | undefined {
  if (axios.isAxiosError(error)) {
    const payload = error.response?.data as
      | { error?: { code?: unknown }; code?: unknown }
      | undefined
    if (typeof payload?.error?.code === 'string' && payload.error.code) {
      return payload.error.code
    }
    if (typeof payload?.code === 'string' && payload.code) {
      return payload.code
    }
  }
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = (error as { code?: unknown }).code
    if (typeof code === 'string' && code) return code
  }
  return undefined
}

/** Return true for transient transport/server failures where Idempotency-Key retry is safe. */
export function isRetryableTerminateError(error: unknown): boolean {
  if (!axios.isAxiosError(error)) return true
  if (!error.response) return true
  const status = error.response.status
  return status === 408 || status === 502 || status === 503 || status === 504
}
