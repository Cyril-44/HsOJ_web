import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  pageTransition,
  setPageTransitionApiBaseUrl,
  shouldTrackPageRequest,
} from './page-transition'

describe('pageTransition', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    setPageTransitionApiBaseUrl('/api')
    pageTransition.resetForTests()
  })

  afterEach(() => {
    pageTransition.resetForTests()
    vi.useRealTimers()
  })

  it('filters eligible GET page requests and excludes background/stream calls', () => {
    expect(shouldTrackPageRequest('GET', '/problems')).toBe(true)
    expect(shouldTrackPageRequest('get', '/pastes/123')).toBe(true)
    expect(shouldTrackPageRequest('POST', '/problems')).toBe(false)
    expect(shouldTrackPageRequest('GET', '/auth/recaptcha-policy')).toBe(false)
    expect(shouldTrackPageRequest('GET', '/submissions/1/events')).toBe(false)
    expect(shouldTrackPageRequest('GET', '/personal/files/1/upload-stream')).toBe(false)
    expect(shouldTrackPageRequest('GET', '/problems/catalog/banks')).toBe(false)
    expect(shouldTrackPageRequest('GET', '/personal/files/1/raw')).toBe(false)
  })

  it('stays dimmed and visible across route resolve + initial GETs, then finishes smoothly', () => {
    pageTransition.beginNavigation()
    expect(pageTransition.mode.value).toBe('navigation')
    expect(pageTransition.visible.value).toBe(true)
    expect(pageTransition.dimmed.value).toBe(true)

    pageTransition.markRouteSettled(false)
    const done1 = pageTransition.trackPageRequest('GET', '/problems')
    const done2 = pageTransition.trackPageRequest('GET', '/teams/1')

    vi.advanceTimersByTime(100)
    expect(pageTransition.visible.value).toBe(true)
    expect(pageTransition.dimmed.value).toBe(true)

    done1()
    vi.advanceTimersByTime(100)
    expect(pageTransition.visible.value).toBe(true)
    expect(pageTransition.finishing.value).toBe(false)

    done2()
    vi.advanceTimersByTime(20)
    expect(pageTransition.finishing.value).toBe(true)
    expect(pageTransition.dimmed.value).toBe(false)

    vi.advanceTimersByTime(280)
    expect(pageTransition.mode.value).toBe('idle')
    expect(pageTransition.visible.value).toBe(false)
  })

  it('keeps navigation loading active indefinitely while routePending (beforeResolve API waiting)', () => {
    pageTransition.beginNavigation()
    pageTransition.trackPageRequest('GET', '/submissions/slow')
    vi.advanceTimersByTime(60_000)
    expect(pageTransition.mode.value).toBe('navigation')
    expect(pageTransition.dimmed.value).toBe(true)
    expect(pageTransition.finishing.value).toBe(false)

    pageTransition.markRouteSettled(true)
    expect(pageTransition.finishing.value).toBe(true)
    vi.advanceTimersByTime(280)
    expect(pageTransition.mode.value).toBe('idle')
  })

  it('seamlessly absorbs chained child-route requests within debounce window', () => {
    pageTransition.beginNavigation()
    pageTransition.markRouteSettled(false)
    const parentDone = pageTransition.trackPageRequest('GET', '/teams/1')
    vi.advanceTimersByTime(80)
    parentDone()
    vi.advanceTimersByTime(10)
    const childDone = pageTransition.trackPageRequest('GET', '/problems')
    vi.advanceTimersByTime(100)
    expect(pageTransition.dimmed.value).toBe(true)
    expect(pageTransition.finishing.value).toBe(false)

    childDone()
    vi.advanceTimersByTime(320)
    expect(pageTransition.mode.value).toBe('idle')
  })

  it('shows top bar without dimming for slow in-page activity GETs', () => {
    const done = pageTransition.trackPageRequest('GET', '/problems?page=2')
    vi.advanceTimersByTime(50)
    expect(pageTransition.visible.value).toBe(false)

    vi.advanceTimersByTime(90)
    expect(pageTransition.mode.value).toBe('activity')
    expect(pageTransition.visible.value).toBe(true)
    expect(pageTransition.dimmed.value).toBe(false)

    done()
    expect(pageTransition.finishing.value).toBe(true)
    vi.advanceTimersByTime(320)
    expect(pageTransition.mode.value).toBe('idle')
  })

  it('supersedes stale navigation cleanly when a newer navigation starts', () => {
    pageTransition.beginNavigation()
    pageTransition.markRouteSettled(false)
    const staleDone = pageTransition.trackPageRequest('GET', '/problems/a')

    pageTransition.beginNavigation()
    pageTransition.markRouteSettled(false)
    const freshDone = pageTransition.trackPageRequest('GET', '/problems/b')
    vi.advanceTimersByTime(80)

    staleDone()
    vi.advanceTimersByTime(50)
    expect(pageTransition.dimmed.value).toBe(true)
    expect(pageTransition.finishing.value).toBe(false)

    freshDone()
    vi.advanceTimersByTime(350)
    expect(pageTransition.mode.value).toBe('idle')
  })

  it('falls back to idle after safety timeout if a request hangs forever', () => {
    pageTransition.beginNavigation()
    pageTransition.markRouteSettled(false)
    pageTransition.trackPageRequest('GET', '/hung')
    vi.advanceTimersByTime(15_000)
    expect(pageTransition.finishing.value).toBe(true)
    vi.advanceTimersByTime(350)
    expect(pageTransition.mode.value).toBe('idle')
  })
})
