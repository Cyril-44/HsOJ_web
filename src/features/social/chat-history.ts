import type { Message } from './api'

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
