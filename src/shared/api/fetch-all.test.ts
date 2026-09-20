import { describe, expect, it } from 'vitest'
import { fetchAllPages } from './fetch-all'

describe('fetchAllPages', () => {
  it('跟随游标直到为空并合并所有条目', async () => {
    const pages: Record<string, string[]> = {
      '': ['a', 'b'],
      cursor1: ['c'],
      cursor2: ['d', 'e'],
    }
    const calls: Array<string | undefined> = []
    const items = await fetchAllPages(async (cursor) => {
      calls.push(cursor)
      const batch = pages[cursor ?? ''] ?? []
      const next =
        cursor === 'cursor2' ? undefined : `cursor${Number(cursor?.slice(-1) ?? 0) + 1}`
      return { items: batch, nextCursor: batch.length ? next : undefined }
    })
    expect(items).toEqual(['a', 'b', 'c', 'd', 'e'])
    expect(calls).toEqual([undefined, 'cursor1', 'cursor2'])
  })

  it('单页即结束时只请求一次', async () => {
    let calls = 0
    const items = await fetchAllPages(async () => {
      calls++
      return { items: [1, 2, 3], nextCursor: '' }
    })
    expect(items).toEqual([1, 2, 3])
    expect(calls).toBe(1)
  })

  it('超过 maxPages 仍不终止时抛错防御', async () => {
    await expect(
      fetchAllPages(async () => ({ items: [1], nextCursor: 'forever' }), 3),
    ).rejects.toThrow('Pagination limit exceeded')
  })
})
