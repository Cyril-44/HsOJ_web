import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AxiosResponse } from 'axios'
import type { LocationQuery } from 'vue-router'
import {
  clearRoutePrefetch,
  consumeCustomPrefetch,
  consumeHttpPrefetch,
  deleteHttpPrefetch,
  normalizePrefetchKey,
  registerCustomPrefetch,
  registerHttpPrefetch,
  type HttpPrefetchOutcome,
} from './prefetch-handoff'
import { buildRoutePrefetchPlan } from './route-prefetch-plan'
import { startNativeNavIndicator } from './native-nav-indicator'

describe('prefetch-handoff', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    clearRoutePrefetch()
  })

  afterEach(() => {
    clearRoutePrefetch()
    vi.useRealTimers()
  })

  it('normalizes query parameter order to produce stable keys', () => {
    expect(
      normalizePrefetchKey('/api/submissions?pageSize=50&scope=public&page=1'),
    ).toBe('/api/submissions?page=1&pageSize=50&scope=public')
    expect(
      normalizePrefetchKey('/api/submissions?page=1&pageSize=50&scope=public'),
    ).toBe('/api/submissions?page=1&pageSize=50&scope=public')
  })

  it('consumes each HTTP handoff entry strictly once and clears on mutation', async () => {
    const response = { status: 200, data: { data: { id: 'sub-1' } } } as AxiosResponse
    const outcome = Promise.resolve<HttpPrefetchOutcome>({ ok: true, response })
    const key = normalizePrefetchKey('/api/submissions/sub-1')
    registerHttpPrefetch(key, outcome)

    const first = consumeHttpPrefetch(key)
    expect(first).toBe(outcome)
    expect(await first).toEqual({ ok: true, response })
    // Second read must miss (one-shot handoff, never a persistent cache).
    expect(consumeHttpPrefetch(key)).toBeNull()

    registerHttpPrefetch(key, outcome)
    clearRoutePrefetch()
    expect(consumeHttpPrefetch(key)).toBeNull()
  })

  it('passes through settled HTTP errors and expires stale unconsumed entries', async () => {
    const err = new Error('500')
    const key = normalizePrefetchKey('/api/problems/demo/editor')
    registerHttpPrefetch(key, Promise.resolve({ ok: false, error: err }))
    const consumed = consumeHttpPrefetch(key)
    expect(await consumed).toEqual({ ok: false, error: err })

    registerHttpPrefetch(key, Promise.resolve({ ok: false, error: err }))
    vi.advanceTimersByTime(6_000)
    expect(consumeHttpPrefetch(key)).toBeNull()
  })

  it('only deletes matching promise reference on abort cleanup and handles custom handoff', async () => {
    const key = '/api/blogs'
    const stale = Promise.resolve<HttpPrefetchOutcome>({
      ok: false,
      error: new Error('aborted'),
    })
    const fresh = Promise.resolve<HttpPrefetchOutcome>({
      ok: true,
      response: { status: 200, data: {} } as AxiosResponse,
    })
    registerHttpPrefetch(key, fresh)
    deleteHttpPrefetch(key, stale)
    expect(consumeHttpPrefetch(key)).toBe(fresh)

    const custom = Promise.resolve({ title: 'About', body: 'Hello' })
    registerCustomPrefetch('site-page:about:zh-CN', custom)
    expect(await consumeCustomPrefetch('site-page:about:zh-CN')).toEqual({
      title: 'About',
      body: 'Hello',
    })
    expect(consumeCustomPrefetch('site-page:about:zh-CN')).toBeNull()
  })
})

describe('buildRoutePrefetchPlan', () => {
  const baseContext = {
    userId: 'user-1',
    userRole: 'user',
    locale: 'zh-CN' as const,
    advancedEditorEnabled: true,
    enteringUserProfileLayout: false,
  }

  it('prefetches delegated admin pages only when that capability is granted', () => {
    const route = { path: '/admin/logs', params: {}, query: {}, meta: {} }
    expect(buildRoutePrefetchPlan(route, { ...baseContext, userRole: 'moderator' }).gets).toEqual([])
    expect(buildRoutePrefetchPlan(route, { ...baseContext, userRole: 'moderator', adminPermissions: ['admin.logs.view'] }).gets[0]?.url).toBe('/admin/logs')
    expect(buildRoutePrefetchPlan({ ...route, path: '/admin/file-import-domains' }, { ...baseContext, userRole: 'moderator', adminPermissions: ['admin.logs.view'] }).gets).toEqual([])
    expect(buildRoutePrefetchPlan({ ...route, path: '/admin/judge' }, { ...baseContext, userRole: 'moderator', adminPermissions: ['admin.submissions.view'] }).gets).toEqual([])
    expect(buildRoutePrefetchPlan({ ...route, path: '/admin/judge' }, { ...baseContext, userRole: 'admin', userIsActive: false }).gets).toEqual([])
    expect(buildRoutePrefetchPlan({ ...route, path: '/admin/judge' }, { ...baseContext, userRole: 'admin', userIsActive: true }).gets).toEqual([
      { url: '/admin/judge/workers' },
      { url: '/admin/judge/queue', params: { page: 1, pageSize: 50 } },
    ])
  })

  it('prefetches problem submissions using the URL scope and gates All to active admins', () => {
    const route = { path: '/problems/P001/submissions', params: { slug: 'P001' }, query: { scope: 'all', page: '3' }, meta: {} }
    const admin = buildRoutePrefetchPlan(route, { ...baseContext, userRole: 'admin', userIsActive: true })
    expect(admin.gets[0]?.params).toMatchObject({ problemSlug: 'P001', scope: 'all', page: 3 })
    const ordinaryUser = buildRoutePrefetchPlan(route, baseContext)
    expect(ordinaryUser.gets[0]?.params).toMatchObject({ problemSlug: 'P001', scope: 'public', page: 3 })
    const inactiveAdmin = buildRoutePrefetchPlan(route, { ...baseContext, userRole: 'admin', userIsActive: false })
    expect(inactiveAdmin.gets[0]?.params).toMatchObject({ problemSlug: 'P001', scope: 'public', page: 3 })
    const omittedScope = buildRoutePrefetchPlan(
      { path: '/problems/P001/submissions', params: { slug: 'P001' }, query: { page: '2' }, meta: {} },
      baseContext,
    )
    expect(omittedScope.gets[0]?.params).toMatchObject({ problemSlug: 'P001', scope: 'public', page: 2 })
  })

  it('respects requested scope in team problem submission prefetches', () => {
    const route = (scope?: string) => ({
      path: '/team/team-1/problems/P001/submissions',
      params: { slug: 'P001' },
      query: (scope ? { scope, page: '2' } : { page: '2' }) as LocationQuery,
      meta: {},
    })
    const mine = buildRoutePrefetchPlan(route('mine'), baseContext)
    expect(mine.gets[0]?.params).toMatchObject({ problemSlug: 'P001', scope: 'mine', page: 2 })
    expect(mine.gets[0]?.params).not.toHaveProperty('teamId')
    const all = buildRoutePrefetchPlan(route('all'), { ...baseContext, userRole: 'admin', userIsActive: true })
    expect(all.gets[0]?.params).toMatchObject({ problemSlug: 'P001', scope: 'all', page: 2 })
    expect(all.gets[0]?.params).not.toHaveProperty('teamId')
    const team = buildRoutePrefetchPlan(route('team'), baseContext)
    expect(team.gets[0]?.params).toMatchObject({ problemSlug: 'P001', scope: 'team', teamId: 'team-1', page: 2 })
    const omittedScope = buildRoutePrefetchPlan(route(), baseContext)
    expect(omittedScope.gets[0]?.params).toMatchObject({ problemSlug: 'P001', scope: 'public', page: 2 })
    const unresolvedTeam = buildRoutePrefetchPlan(
      { path: '/team//problems/P001/submissions', params: { slug: 'P001' }, query: { scope: 'team' }, meta: {} },
      baseContext,
    )
    expect(unresolvedTeam.gets).toEqual([])
  })

  it('plans submission detail and problem edit tabs accurately', () => {
    const subPlan = buildRoutePrefetchPlan(
      { path: '/submissions/sub-42', params: { id: 'sub-42' }, query: {}, meta: {} },
      baseContext,
    )
    expect(subPlan.gets).toEqual([{ url: '/submissions/sub-42' }])

    // Default statement tab must NOT block on /problems/catalog/*.
    const editStatement = buildRoutePrefetchPlan(
      { path: '/problems/a-plus-b/edit', params: { slug: 'a-plus-b' }, query: {}, meta: {} },
      baseContext,
    )
    expect(editStatement.gets).toEqual([{ url: '/problems/a-plus-b/editor' }])

    // Explicit ?tab=testdata prefetches editor + testdata + files in parallel.
    const editTestdata = buildRoutePrefetchPlan(
      {
        path: '/problems/a-plus-b/edit',
        params: { slug: 'a-plus-b' },
        query: { tab: 'testdata' },
        meta: {},
      },
      baseContext,
    )
    expect(editTestdata.gets.map((g) => g.url)).toEqual([
      '/problems/a-plus-b/editor',
      '/problems/a-plus-b/editor/testdata',
      '/problems/a-plus-b/files',
    ])

    // Explicit ?tab=config prefetches editor + reference catalogs.
    const editConfig = buildRoutePrefetchPlan(
      {
        path: '/problems/a-plus-b/edit',
        params: { slug: 'a-plus-b' },
        query: { tab: 'config' },
        meta: {},
      },
      baseContext,
    )
    expect(editConfig.gets.map((g) => g.url)).toEqual([
      '/problems/a-plus-b/editor',
      '/problems/catalog/banks',
      '/problems/catalog/types',
      '/problems/catalog/languages',
    ])
  })

  it('respects explicit ?banks= on /problems and defers Monaco only to code editor pages', () => {
    const withBanks = buildRoutePrefetchPlan(
      { path: '/problems', params: {}, query: { banks: 'bank-1' }, meta: {} },
      baseContext,
    )
    expect(withBanks.problemsDefaultBanks).toBeUndefined()
    expect(withBanks.gets).toEqual([
      {
        url: '/problems',
        params: {
          q: undefined,
          difficulty: undefined,
          tags: undefined,
          scope: undefined,
          bankIds: 'bank-1',
          page: 1,
          pageSize: 50,
        },
      },
    ])

    const withoutBanks = buildRoutePrefetchPlan(
      { path: '/problems', params: {}, query: {}, meta: {} },
      baseContext,
    )
    expect(withoutBanks.problemsDefaultBanks).toEqual({
      q: undefined,
      difficulty: undefined,
      tags: undefined,
      page: 1,
      pageSize: 50,
    })

    const explicitScope = buildRoutePrefetchPlan(
      { path: '/problems', params: {}, query: { scope: 'public', banks: 'bank-1' }, meta: {} },
      baseContext,
    )
    expect(explicitScope.gets[0]?.params?.scope).toBe('public')

    const idePlan = buildRoutePrefetchPlan(
      { path: '/problems/demo/ide', params: { slug: 'demo' }, query: {}, meta: {} },
      baseContext,
    )
    expect(idePlan.gets).toEqual([{ url: '/problems/demo' }])
    expect(idePlan.loadMonaco).toBe(true)

    const idePlain = buildRoutePrefetchPlan(
      { path: '/problems/demo/ide', params: { slug: 'demo' }, query: {}, meta: {} },
      { ...baseContext, advancedEditorEnabled: false },
    )
    expect(idePlain.loadMonaco).toBeUndefined()
  })

  it('plans team-scoped routes, blog/discussion replies, site pages, and chat cleanly', () => {
    const teamBlog = buildRoutePrefetchPlan(
      {
        path: '/team/team-9/blogs/hello',
        params: { teamUuid: 'team-9', slug: 'hello' },
        query: {},
        meta: {},
      },
      baseContext,
    )
    expect(teamBlog.teamUuid).toBe('team-9')
    expect(teamBlog.gets).toEqual([
      { url: '/blogs/hello' },
      {
        url: '/blogs/hello/comments',
        params: {
          sort: 'floor',
          order: 'asc',
          view: 'linear',
          page: 1,
          pageSize: 20,
        },
      },
    ])

    const aboutPlan = buildRoutePrefetchPlan(
      { path: '/about', params: {}, query: {}, meta: {} },
      baseContext,
    )
    expect(aboutPlan.sitePage).toBe('about')

    const chatPlan = buildRoutePrefetchPlan(
      { path: '/chat', params: {}, query: {}, meta: {} },
      baseContext,
    )
    expect(chatPlan.loadChat).toBe(true)
    expect(chatPlan.gets).toEqual([{ url: '/chat/conversations', params: { page: 1 } }])
  })
})

describe('native-nav-indicator fallback', () => {
  it('safely returns a no-op handle when window.navigation is unavailable', async () => {
    const onStop = vi.fn()
    const handle = startNativeNavIndicator(onStop)
    await handle.stop()
    expect(onStop).not.toHaveBeenCalled()
  })
})
