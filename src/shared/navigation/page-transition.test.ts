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

  it('immediately clears dim on markRouteSettled without waiting for post-mount secondary GETs', () => {
    pageTransition.beginNavigation()
    expect(pageTransition.mode.value).toBe('navigation')
    expect(pageTransition.visible.value).toBe(true)
    expect(pageTransition.dimmed.value).toBe(true)

    pageTransition.markRouteSettled(false)
    expect(pageTransition.dimmed.value).toBe(false)
    expect(pageTransition.finishing.value).toBe(true)

    // Fast post-mount secondary requests (< 120ms) finish silently without re-dimming.
    const fastSidebar = pageTransition.trackPageRequest('GET', '/submissions')
    const fastProfile = pageTransition.trackPageRequest('GET', '/users/1/profile')
    vi.advanceTimersByTime(60)
    expect(pageTransition.dimmed.value).toBe(false)
    fastSidebar()
    fastProfile()

    vi.advanceTimersByTime(220)
    expect(pageTransition.mode.value).toBe('idle')
    expect(pageTransition.visible.value).toBe(false)
  })

  it('keeps navigation loading active indefinitely while routePending without leaking into activity bar', () => {
    pageTransition.beginNavigation()
    const prefetchDone = pageTransition.trackPageRequest('GET', '/submissions/slow')
    vi.advanceTimersByTime(60_000)
    expect(pageTransition.mode.value).toBe('navigation')
    expect(pageTransition.dimmed.value).toBe(true)
    expect(pageTransition.finishing.value).toBe(false)

    pageTransition.markRouteSettled(false)
    prefetchDone()
    expect(pageTransition.dimmed.value).toBe(false)
    expect(pageTransition.finishing.value).toBe(true)

    vi.advanceTimersByTime(280)
    expect(pageTransition.mode.value).toBe('idle')
  })

  it('shows only non-dimming top activity bar when post-settle secondary GETs stay slow', () => {
    pageTransition.beginNavigation()
    pageTransition.markRouteSettled(false)
    expect(pageTransition.dimmed.value).toBe(false)

    const slowSidebar = pageTransition.trackPageRequest('GET', '/contests')
    vi.advanceTimersByTime(150)
    expect(pageTransition.mode.value).toBe('activity')
    expect(pageTransition.visible.value).toBe(true)
    expect(pageTransition.dimmed.value).toBe(false)
    expect(pageTransition.finishing.value).toBe(false)

    slowSidebar()
    expect(pageTransition.finishing.value).toBe(true)
    expect(pageTransition.dimmed.value).toBe(false)
    vi.advanceTimersByTime(280)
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

  it('handles aborted navigation and superseded navigation cleanly', () => {
    pageTransition.beginNavigation()
    pageTransition.markRouteSettled(true)
    expect(pageTransition.dimmed.value).toBe(false)
    expect(pageTransition.finishing.value).toBe(true)
    vi.advanceTimersByTime(280)
    expect(pageTransition.mode.value).toBe('idle')

    pageTransition.beginNavigation()
    pageTransition.markRouteSettled(false)
    pageTransition.beginNavigation()
    expect(pageTransition.dimmed.value).toBe(true)
    expect(pageTransition.finishing.value).toBe(false)

    pageTransition.failNavigation()
    expect(pageTransition.dimmed.value).toBe(false)
    expect(pageTransition.finishing.value).toBe(true)
    vi.advanceTimersByTime(280)
    expect(pageTransition.mode.value).toBe('idle')
  })
})
