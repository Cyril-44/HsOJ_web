import { describe, expect, it } from 'vitest'
import type { Message } from './api'
import { chatTimeline, mergeChatHistory } from './chat-history'

const message = (sequence: number) =>
  ({ id: String(sequence), sequence }) as Message

describe('chat time separators', () => {
  it('groups consecutive messages until a five-minute pause or local midnight', () => {
    const messages = ['23:50:00', '23:54:59', '23:59:59', '00:00:01'].map(
      (time, i) => ({
        ...message(i + 1),
        createdAt: `2026-12-${i === 3 ? '15' : '14'}T${time}`,
      }),
    )
    const rows = chatTimeline(messages.reverse(), 'zh-CN')
    expect(rows.map((row) => row.sequence)).toEqual([1, 2, 3, 4])
    expect(rows[0].groupTime).toContain('23:50')
    expect(rows[1].groupTime).toBe(rows[0].groupTime)
    expect(rows[1].fullTime).toContain('23:54:59')
    expect(rows[2].groupTime).toContain('23:59')
    expect(rows[3].groupTime).toContain('00:00')
  })
})

describe('chat history reconciliation', () => {
  it('keeps missed intermediate pages reachable after a long disconnect', () => {
    const previous = Array.from({ length: 30 }, (_, n) => message(n + 71))
    const incoming = Array.from({ length: 30 }, (_, n) => message(n + 151))
    const result = mergeChatHistory(previous, incoming, 71, 151, false)
    expect(result.cursor).toBe(151)
    expect(result.items.map((item) => item.sequence)).toEqual(
      incoming.map((item) => item.sequence),
    )
    const backfill = Array.from({ length: 30 }, (_, n) => message(n + 121))
    const older = mergeChatHistory(
      result.items,
      backfill,
      result.cursor,
      121,
      true,
    )
    expect(older.items).toHaveLength(60)
    expect(older.cursor).toBe(121)
  })
  it('deduplicates messages without reopening fully loaded older history', () => {
    const result = mergeChatHistory(
      [message(1), message(2)],
      [message(2), message(3)],
      0,
      2,
      false,
    )
    expect(result.items.map((item) => item.sequence)).toEqual([1, 2, 3])
    expect(result.cursor).toBe(0)
  })
  it('uses the first server cursor even when a sent message is already displayed', () => {
    const result = mergeChatHistory(
      [message(99)],
      [message(98), message(99)],
      null,
      98,
      false,
    )
    expect(result.cursor).toBe(98)
    expect(result.items).toHaveLength(2)
  })
})
