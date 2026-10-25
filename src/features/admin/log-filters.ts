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
