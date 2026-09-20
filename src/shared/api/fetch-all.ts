export type CursorPage<T> = { items: T[]; nextCursor?: string }

/**
 * 游标分页拉全：循环取页直到 nextCursor 为空。
 * 用于把“加载更多”型列表端点（博客/讨论/比赛）转成全量数组，
 * 供客户端数字分页使用；maxPages 防御游标不终止的异常服务端。
 */
export async function fetchAllPages<T>(
  fetchPage: (cursor?: string) => Promise<CursorPage<T>>,
  maxPages = 500,
): Promise<T[]> {
  const items: T[] = []
  let cursor: string | undefined
  for (let fetched = 0; fetched < maxPages; fetched++) {
    const result = await fetchPage(cursor)
    items.push(...result.items)
    cursor = result.nextCursor
    if (!cursor) return items
  }
  throw new Error(`Pagination limit exceeded (${maxPages} pages)`)
}
