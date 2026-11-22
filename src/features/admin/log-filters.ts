/** Inclusive calendar dates in the viewer's timezone; the API upper bound is exclusive. */
export function logDateRange(
  from: string,
  to: string,
): { from?: string; to?: string } | null {
  const start = from ? new Date(`${from}T00:00:00`) : undefined
  const end = to ? new Date(`${to}T00:00:00`) : undefined
  if (
    (start && !Number.isFinite(start.getTime())) ||
    (end && !Number.isFinite(end.getTime()))
  )
    return null
  if (end) end.setDate(end.getDate() + 1)
  if (start && end && start >= end) return null
  return { from: start?.toISOString(), to: end?.toISOString() }
}

export const HTTP_STATUS_CLASSES = ['2xx', '3xx', '4xx', '5xx'] as const

export const COMMON_HTTP_STATUS_CODES = [
  '200',
  '201',
  '202',
  '204',
  '400',
  '401',
  '403',
  '404',
  '409',
  '413',
  '429',
  '500',
  '502',
  '503',
] as const

const STATUS_CODE_PATTERN = /^[1-5][0-9]{2}$/
const STATUS_CLASS_PATTERN = /^[1-5]xx$/

/** Validate and normalize HTTP status codes (100–599) and classes (1xx–5xx). */
export function parseStatusCodesFilter(
  values: readonly string[],
): string[] | null {
  const normalized: string[] = []
  const seen = new Set<string>()
  for (const raw of values) {
    const value = raw.trim().toLowerCase()
    if (!value) continue
    if (
      !STATUS_CODE_PATTERN.test(value) &&
      !STATUS_CLASS_PATTERN.test(value)
    ) {
      return null
    }
    if (!seen.has(value)) {
      seen.add(value)
      normalized.push(value)
    }
  }
  return normalized
}
