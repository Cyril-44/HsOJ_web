/**
 * 全站列表分页：尺寸集中定义（暂定值，调整只改这里），
 * 页码窗口与切片为纯函数，供 PaginationBar 与 usePagination 复用。
 */
export const PAGE_SIZES = {
  problems: 50,
  blogs: 20,
  discussions: 25,
  driveFiles: 30,
  contests: 50,
  teams: 30,
  users: 50,
  submissions: 50,
  pastes: 30,
} as const

export type PageKind = keyof typeof PAGE_SIZES

export type PageToken = number | 'ellipsis'

/**
 * 页码按钮窗口：总页数 ≤ 7 全展开；否则保留首末两页、
 * 首末的相邻页与当前页 ±2，跨度大于 1 的空隙用省略号占位。
 */
export function pageWindow(current: number, pages: number): PageToken[] {
  if (pages <= 7)
    return Array.from({ length: pages }, (_, index) => index + 1)
  const clamp = (value: number) => Math.min(pages, Math.max(1, value))
  const keep = new Set<number>([
    1,
    2,
    pages - 1,
    pages,
    clamp(current - 2),
    clamp(current - 1),
    clamp(current),
    clamp(current + 1),
    clamp(current + 2),
  ])
  const tokens: PageToken[] = []
  let previous = 0
  for (let p = 1; p <= pages; p++) {
    if (!keep.has(p)) continue
    if (p - previous > 1) tokens.push('ellipsis')
    tokens.push(p)
    previous = p
  }
  return tokens
}

/** 切出第 page 页（越界自动收敛到有效范围；空列表返回空页）。 */
export function slicePage<T>(items: T[], page: number, pageSize: number): T[] {
  const pages = Math.max(1, Math.ceil(items.length / pageSize))
  const current = Math.min(Math.max(1, page), pages)
  return items.slice((current - 1) * pageSize, current * pageSize)
}
