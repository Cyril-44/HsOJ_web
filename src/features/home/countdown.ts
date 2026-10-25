/** Compare calendar days, avoiding UTC date shifts and DST's 23/25-hour days. */
export function calendarDaysUntil(
  date: string,
  now = new Date(),
): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date.startsWith('0000-')) return null
  const target = new Date(`${date}T00:00:00Z`)
  if (
    !Number.isFinite(target.getTime()) ||
    target.toISOString().slice(0, 10) !== date
  )
    return null
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())
  return Math.round((target.getTime() - today) / 86_400_000)
}
