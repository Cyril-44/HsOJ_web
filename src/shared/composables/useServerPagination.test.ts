import { afterEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, reactive, ref } from 'vue'
import type { RouteLocationNormalizedLoaded, Router } from 'vue-router'
import { parsePageQuery, useServerPagination } from './useServerPagination'

const scopes: ReturnType<typeof effectScope>[] = []
afterEach(() => scopes.splice(0).forEach((scope) => scope.stop()))

function makeRoute(query: Record<string, unknown> = {}) {
  const route = reactive({ path: '/submissions', query, hash: '#results' })
  const history = [structuredClone(query)]
  let index = 0
  const navigate = vi.fn(async (location: { path: string; query: Record<string, unknown>; hash: string }, push: boolean) => {
    if (push) {
      history.splice(index + 1)
      history.push(structuredClone(location.query))
      index += 1
    } else {
      history[index] = structuredClone(location.query)
    }
    route.path = location.path
    route.query = location.query as typeof route.query
    route.hash = location.hash
  })
  const router = {
    push: (location: Parameters<typeof navigate>[0]) => navigate(location, true),
    replace: (location: Parameters<typeof navigate>[0]) => navigate(location, false),
    back() {
      if (index > 0) {
        index -= 1
        route.query = structuredClone(history[index])
      }
    },
    forward() {
      if (index < history.length - 1) {
        index += 1
        route.query = structuredClone(history[index])
      }
    },
  }
  return {
    route: route as unknown as RouteLocationNormalizedLoaded,
    router: router as unknown as Router,
    navigate,
    current: () => route.query as Record<string, unknown>,
    back: () => router.back(),
    forward: () => router.forward(),
  }
}

function setup(options: Parameters<typeof useServerPagination<string>>[0]) {
  const scope = effectScope()
  scopes.push(scope)
  return scope.run(() => useServerPagination(options))!
}

describe('useServerPagination URL state', () => {
  it('works without a router when URL sync is not opted into', async () => {
    const fetchPage = vi.fn(async (page: number) => ({ items: [`page-${page}`], total: 120 }))
    const pager = setup({ kind: 'submissions', fetchPage })
    await pager.load(2)
    expect(pager.page.value).toBe(2)
    expect(fetchPage).toHaveBeenCalledOnce()
  })

  it('parses only bounded positive integer query values', () => {
    expect(parsePageQuery('4')).toBe(4)
    for (const value of [undefined, null, '', '0', '-3', '2.5', '01', '1e2', '9'.repeat(40)])
      expect(parsePageQuery(value)).toBe(1)
  })

  it('loads the deep linked page once, pushes page navigation, and follows back/forward URL changes', async () => {
    const urls = makeRoute({ page: '3', filter: 'kept' })
    const fetchPage = vi.fn(async (page: number) => ({ items: [`page-${page}`], total: 250 }))
    const pager = setup({
      kind: 'submissions',
      fetchPage,
      urlSync: { route: urls.route, router: urls.router },
    })

    expect(pager.page.value).toBe(3)
    await pager.load()
    expect(fetchPage.mock.calls.map(([page]) => page)).toEqual([3])
    expect(urls.current()).toEqual({ page: '3', filter: 'kept' })

    pager.go(4)
    await vi.waitFor(() => expect(pager.items.value).toEqual(['page-4']))
    expect(urls.current()).toEqual({ page: '4', filter: 'kept' })
    urls.back()
    await nextTick()
    await vi.waitFor(() => expect(pager.items.value).toEqual(['page-3']))
    urls.forward()
    await nextTick()
    await vi.waitFor(() => expect(pager.items.value).toEqual(['page-4']))
    expect(fetchPage.mock.calls.map(([page]) => page)).toEqual([3, 4, 3, 4])
  })

  it('normalizes invalid query values and preserves other query fields and hash', async () => {
    const urls = makeRoute({ page: '-8', q: 'needle' })
    const pager = setup({
      kind: 'submissions',
      fetchPage: async (page) => ({ items: [String(page)], total: 100 }),
      urlSync: { route: urls.route, router: urls.router },
    })
    await pager.load()
    expect(urls.current()).toEqual({ page: '1', q: 'needle' })
    expect(urls.route.hash).toBe('#results')
  })

  it('resets to page one on filter changes and clamps a stale out-of-range deep link', async () => {
    const urls = makeRoute({ page: '9', q: 'old' })
    const signature = ref('old')
    const fetchPage = vi.fn(async (page: number) => ({
      items: page > 2 ? [] : [`page-${page}`],
      total: page > 2 ? 75 : 75,
    }))
    const pager = setup({
      kind: 'submissions',
      fetchPage,
      filterSignature: signature,
      urlSync: { route: urls.route, router: urls.router },
    })
    await pager.load()
    expect(fetchPage.mock.calls.map(([page]) => page)).toEqual([9, 2])
    expect(pager.page.value).toBe(2)
    expect(urls.current()).toEqual({ page: '2', q: 'old' })

    signature.value = 'new'
    await nextTick()
    await vi.waitFor(() => expect(pager.page.value).toBe(1))
    expect(urls.current()).toEqual({ page: '1', q: 'old' })
  })

  it('ignores an older page response after rapid URL-backed navigation', async () => {
    const urls = makeRoute({ page: '1' })
    let resolvePageTwo!: (result: { items: string[]; total: number }) => void
    const fetchPage = vi.fn((page: number) => {
      if (page === 2)
        return new Promise<{ items: string[]; total: number }>((resolve) => {
          resolvePageTwo = resolve
        })
      return Promise.resolve({ items: [`page-${page}`], total: 250 })
    })
    const pager = setup({
      kind: 'submissions',
      fetchPage,
      urlSync: { route: urls.route, router: urls.router },
    })
    await pager.load()
    pager.go(2)
    pager.go(3)
    await vi.waitFor(() => expect(pager.items.value).toEqual(['page-3']))
    resolvePageTwo({ items: ['page-2'], total: 250 })
    await nextTick()
    expect(pager.items.value).toEqual(['page-3'])
  })

  it('does not clamp or change a destination URL when an out-of-range response arrives after unmount', async () => {
    const urls = makeRoute({ page: '8', source: 'list' })
    let resolvePage!: (result: { items: string[]; total: number }) => void
    const fetchPage = vi.fn(() => new Promise<{ items: string[]; total: number }>((resolve) => {
      resolvePage = resolve
    }))
    const scope = effectScope()
    scopes.push(scope)
    const pager = scope.run(() => useServerPagination({
      kind: 'submissions',
      fetchPage,
      urlSync: { route: urls.route, router: urls.router },
    }))!

    const pending = pager.load()
    expect(fetchPage).toHaveBeenCalledOnce()
    scope.stop()
    urls.route.path = '/destination'
    urls.route.query = { tab: 'kept' }
    urls.route.hash = '#destination'
    resolvePage({ items: [], total: 75 })
    await pending
    await nextTick()

    expect(fetchPage).toHaveBeenCalledOnce()
    expect(pager.page.value).toBe(8)
    expect(urls.route.path).toBe('/destination')
    expect(urls.current()).toEqual({ tab: 'kept' })
    expect(urls.route.hash).toBe('#destination')
  })
})
