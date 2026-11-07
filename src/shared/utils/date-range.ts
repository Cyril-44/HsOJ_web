/** Convert inclusive browser-local dates to a half-open RFC3339 range. */
export function localDateRange(from: string, through: string) {
  if (!from && !through) return {}
  const start = from ? new Date(`${from}T00:00:00`) : undefined
  const end = through ? new Date(`${through}T00:00:00`) : undefined
  if (
    (start && Number.isNaN(start.getTime())) ||
    (end && Number.isNaN(end.getTime())) ||
    (start && end && start.getTime() > end.getTime())
  )
    return {}
  if (end) end.setDate(end.getDate() + 1)
  return {
    createdFrom: start?.toISOString(),
    createdBefore: end?.toISOString(),
  }
}
