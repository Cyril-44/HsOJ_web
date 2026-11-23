import { computed, ref } from 'vue'

let configuredApiBaseUrl = (
  import.meta.env?.VITE_API_BASE_URL?.trim() || 'http://localhost:8080'
).replace(/\/+$/, '')

export function setPageTransitionApiBaseUrl(baseUrl: string) {
  configuredApiBaseUrl = baseUrl.replace(/\/+$/, '')
}

export type TransitionMode = 'idle' | 'navigation' | 'activity'

const NAV_SETTLE_CAPTURE_MS = 24
const NAV_CHAIN_DEBOUNCE_MS = 16
const ACTIVITY_SHOW_DELAY_MS = 120
const FINISH_DURATION_MS = 260
const SAFETY_TIMEOUT_MS = 15_000

const mode = ref<TransitionMode>('idle')
const finishing = ref(false)

let navId = 0
let routePending = false
let settleWindowOpen = false
const navRequests = new Set<symbol>()
const activityRequests = new Set<symbol>()

let settleTimer: ReturnType<typeof setTimeout> | undefined
let chainTimer: ReturnType<typeof setTimeout> | undefined
let finishTimer: ReturnType<typeof setTimeout> | undefined
let safetyTimer: ReturnType<typeof setTimeout> | undefined
let activityDelayTimer: ReturnType<typeof setTimeout> | undefined

function clearTimer(timer: ReturnType<typeof setTimeout> | undefined) {
  if (timer !== undefined) clearTimeout(timer)
  return undefined
}

function clearNavTimers() {
  settleTimer = clearTimer(settleTimer)
  chainTimer = clearTimer(chainTimer)
  safetyTimer = clearTimer(safetyTimer)
}

function resolveApiPath(rawUrl: string): string | null {
  if (!rawUrl) return null
  if (typeof window === 'undefined') {
    const clean = rawUrl.split('?')[0] ?? ''
    return clean.startsWith('/') ? clean : null
  }
  try {
    const base = new URL(configuredApiBaseUrl, window.location.origin)
    const target = new URL(rawUrl, base.href.endsWith('/') ? base.href : `${base.href}/`)
    const basePath = base.pathname.replace(/\/$/, '')
    if (rawUrl.startsWith('/')) {
      const normalized = rawUrl.split('?')[0] ?? ''
      if (basePath && normalized.startsWith(`${basePath}/`))
        return normalized.slice(basePath.length)
      return normalized
    }
    if (target.origin !== base.origin) return null
    if (basePath && !target.pathname.startsWith(`${basePath}/`)) return null
    return basePath ? target.pathname.slice(basePath.length) : target.pathname
  } catch {
    return null
  }
}

export function shouldTrackPageRequest(
  method: string | undefined,
  url: string | undefined,
): boolean {
  if ((method ?? 'get').toLowerCase() !== 'get') return false
  if (!url) return false
  const path = resolveApiPath(url)
  if (!path) return false
  if (path === '/auth/recaptcha-policy') return false
  if (path.endsWith('/events')) return false
  if (path.includes('/upload-stream')) return false
  if (path.startsWith('/problems/catalog/')) return false
  if (path.endsWith('/raw')) return false
  return true
}

function finishTransition(expectedNavId?: number) {
  if (expectedNavId !== undefined && expectedNavId !== navId) return
  if (mode.value === 'idle') return
  clearNavTimers()
  activityDelayTimer = clearTimer(activityDelayTimer)
  finishing.value = true
  finishTimer = clearTimer(finishTimer)
  const finishGeneration = navId
  finishTimer = setTimeout(() => {
    finishTimer = undefined
    if (finishGeneration !== navId) return
    if (activityRequests.size > 0 && mode.value !== 'navigation') {
      finishing.value = false
      mode.value = 'activity'
      return
    }
    finishing.value = false
    mode.value = 'idle'
  }, FINISH_DURATION_MS)
}

function scheduleNavComplete(expectedNavId: number) {
  chainTimer = clearTimer(chainTimer)
  chainTimer = setTimeout(() => {
    chainTimer = undefined
    if (expectedNavId !== navId) return
    if (routePending || settleWindowOpen || navRequests.size > 0) return
    finishTransition(expectedNavId)
  }, NAV_CHAIN_DEBOUNCE_MS)
}

export const pageTransition = {
  mode: computed(() => mode.value),
  finishing: computed(() => finishing.value),
  visible: computed(() => mode.value !== 'idle'),
  dimmed: computed(() => mode.value === 'navigation' && !finishing.value),

  beginNavigation(): number {
    navId += 1
    const current = navId
    clearNavTimers()
    finishTimer = clearTimer(finishTimer)
    activityDelayTimer = clearTimer(activityDelayTimer)
    navRequests.clear()
    routePending = true
    settleWindowOpen = false
    finishing.value = false
    mode.value = 'navigation'

    // Do not force-close while `routePending` is true (router.beforeResolve is
    // actively waiting for target-route APIs); safety fallback starts after
    // `markRouteSettled(false)` once the view has switched.
    return current
  },

  markRouteSettled(abortedOrDuplicated = false) {
    if (mode.value !== 'navigation') return
    const current = navId
    routePending = false
    if (abortedOrDuplicated) {
      settleWindowOpen = false
      navRequests.clear()
      finishTransition(current)
      return
    }
    safetyTimer = clearTimer(safetyTimer)
    safetyTimer = setTimeout(() => {
      safetyTimer = undefined
      if (current === navId && mode.value === 'navigation') {
        routePending = false
        settleWindowOpen = false
        navRequests.clear()
        finishTransition(current)
      }
    }, SAFETY_TIMEOUT_MS)
    settleWindowOpen = true
    settleTimer = clearTimer(settleTimer)
    settleTimer = setTimeout(() => {
      settleTimer = undefined
      if (current !== navId) return
      settleWindowOpen = false
      if (navRequests.size === 0) scheduleNavComplete(current)
    }, NAV_SETTLE_CAPTURE_MS)
  },

  failNavigation() {
    if (mode.value !== 'navigation') return
    routePending = false
    settleWindowOpen = false
    navRequests.clear()
    finishTransition(navId)
  },

  trackPageRequest(
    method: string | undefined,
    url: string | undefined,
  ): () => void {
    if (!shouldTrackPageRequest(method, url)) return () => undefined
    const token = Symbol('page-request')

    if (
      mode.value === 'navigation' &&
      !finishing.value &&
      (routePending ||
        settleWindowOpen ||
        navRequests.size > 0 ||
        chainTimer !== undefined)
    ) {
      const ownerNavId = navId
      chainTimer = clearTimer(chainTimer)
      navRequests.add(token)
      let released = false
      return () => {
        if (released) return
        released = true
        if (ownerNavId !== navId) return
        navRequests.delete(token)
        if (!routePending && !settleWindowOpen && navRequests.size === 0) {
          scheduleNavComplete(ownerNavId)
        }
      }
    }

    activityRequests.add(token)
    if (mode.value === 'idle' || finishing.value) {
      if (activityDelayTimer === undefined) {
        activityDelayTimer = setTimeout(() => {
          activityDelayTimer = undefined
          if (activityRequests.size === 0) return
          if (mode.value === 'navigation' && !finishing.value) return
          finishTimer = clearTimer(finishTimer)
          finishing.value = false
          mode.value = 'activity'
        }, ACTIVITY_SHOW_DELAY_MS)
      }
    }

    let released = false
    return () => {
      if (released) return
      released = true
      activityRequests.delete(token)
      if (activityRequests.size === 0) {
        activityDelayTimer = clearTimer(activityDelayTimer)
        if (mode.value === 'activity' && !finishing.value) {
          finishTransition()
        }
      }
    }
  },

  trackRequestPromise<T>(
    promise: Promise<T>,
    url: string,
    method = 'GET',
  ): Promise<T> {
    const done = pageTransition.trackPageRequest(method, url)
    return promise.finally(done)
  },

  resetForTests() {
    navId += 1
    clearNavTimers()
    finishTimer = clearTimer(finishTimer)
    activityDelayTimer = clearTimer(activityDelayTimer)
    navRequests.clear()
    activityRequests.clear()
    routePending = false
    settleWindowOpen = false
    finishing.value = false
    mode.value = 'idle'
  },
}
