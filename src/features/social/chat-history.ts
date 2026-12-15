import type { Message } from './api'

const timeGap = 5 * 60 * 1000

/** The chat widget centers a separator whenever the date label changes. */
export function chatTimeline(messages: readonly Message[], locale: string) {
  const brief = new Intl.DateTimeFormat(locale, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
  const precise = new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'medium',
    hourCycle: 'h23',
  })
  let previous: Date | undefined
  let groupTime = ''
  return [...messages]
    .sort((a, b) => a.sequence - b.sequence)
    .map((message) => {
      const date = new Date(message.createdAt)
      if (
        !previous ||
        date.getTime() - previous.getTime() >= timeGap ||
        date.toDateString() !== previous.toDateString()
      ) {
        groupTime = brief.format(date)
      }
      previous = date
      return { ...message, groupTime, fullTime: precise.format(date) }
    })
}

/** Keep intermediate history reachable when a reconnect spans several pages.
 * A discontinuous latest window must use its own older-page cursor. */
export function mergeChatHistory(
  previous: Message[],
  incoming: Message[],
  cursor: number | null,
  nextCursor: number,
  older: boolean,
  contiguous = true,
) {
  const maximum = previous.reduce(
    (value, item) => Math.max(value, item.sequence),
    0,
  )
  const minimum = incoming.reduce(
    (value, item) => Math.min(value, item.sequence),
    Infinity,
  )
  const gap =
    contiguous &&
    cursor !== null &&
    maximum > 0 &&
    minimum > maximum + 1 &&
    incoming.length > 0
  if (!older && (cursor === null || gap))
    return { items: incoming, cursor: nextCursor }
  const unique = new Map(previous.map((item) => [item.id, item]))
  for (const item of incoming) unique.set(item.id, item)
  return { items: [...unique.values()], cursor: older ? nextCursor : cursor }
}
