/**
 * Bridges SPA route-prefetch waiting onto the browser's native Navigation API
 * (`window.navigation` + `event.intercept({ handler })`) so Chromium/Edge/Firefox/
 * Safari natively display their real tab loading spinner and native Stop (×)
 * button while waiting for target-page API responses.
 *
 * Uses a same-URL `history: 'replace'` transition (adding zero history entries)
 * and restores Vue Router's `window.history.state` immediately when the pending
 * transition resolves so `history.state.back` / `position` remain intact.
 */

type NavigationInterceptOptions = {
  handler?: () => Promise<void> | void
  focusReset?: 'after-transition' | 'manual'
  scroll?: 'after-transition' | 'manual'
}

type NavigateEventLike = Event & {
  canIntercept: boolean
  info?: unknown
  signal: AbortSignal
  intercept: (options?: NavigationInterceptOptions) => void
}

type NavigationResultLike = {
  committed: Promise<unknown>
  finished: Promise<unknown>
}

type NavigationLike = EventTarget & {
  navigate: (
    url: string,
    options?: {
      history?: 'auto' | 'push' | 'replace'
      info?: unknown
      state?: unknown
    },
  ) => NavigationResultLike
}

const INDICATOR_BRIDGE_KEY = '__hsojNativeNavBridge'

type BridgePayload = {
  [INDICATOR_BRIDGE_KEY]: {
    pending: Promise<void>
    onBrowserStop: () => void
  }
}

type ActiveIndicator = {
  id: number
  startedHref: string
  savedHistoryState: unknown
  resolve: () => void
  finished: Promise<unknown>
  settled: boolean
}

let listenerInstalled = false
let indicatorSeq = 0
let active: ActiveIndicator | null = null

function getNavigationApi(): NavigationLike | null {
  if (typeof window === 'undefined') return null
  const nav = (window as Window & { navigation?: NavigationLike }).navigation
  return nav && typeof nav.navigate === 'function' ? nav : null
}

function ensureNavigateListener(nav: NavigationLike) {
  if (listenerInstalled) return
  listenerInstalled = true
  nav.addEventListener('navigate', (rawEvent) => {
    const event = rawEvent as NavigateEventLike
    if (!event.canIntercept) return
    const payload = event.info as BridgePayload | undefined
    const bridge = payload?.[INDICATOR_BRIDGE_KEY]
    if (!bridge) return
    event.signal.addEventListener(
      'abort',
      () => {
        bridge.onBrowserStop()
      },
      { once: true },
    )
    event.intercept({
      scroll: 'manual',
      focusReset: 'manual',
      handler: () => bridge.pending,
    })
  })
}

function restoreHistoryState(entry: ActiveIndicator) {
  if (typeof window === 'undefined') return
  if (
    window.location.href === entry.startedHref &&
    window.history.state === null &&
    entry.savedHistoryState !== null &&
    entry.savedHistoryState !== undefined
  ) {
    try {
      window.history.replaceState(
        entry.savedHistoryState,
        '',
        entry.startedHref,
      )
    } catch {
      // Non-cloneable or restricted state is safely ignored.
    }
  }
}

export type NativeNavHandle = {
  /** Stop the native browser loading spinner and restore `history.state`. */
  stop: () => Promise<void>
}

const NOOP_HANDLE: NativeNavHandle = {
  stop: async () => undefined,
}

/**
 * Starts a native browser navigation transition while SPA data prefetching runs.
 * Clicking the browser's Stop (×) button triggers `onBrowserStop`.
 */
export function startNativeNavIndicator(
  onBrowserStop: () => void,
): NativeNavHandle {
  const nav = getNavigationApi()
  if (!nav || typeof window === 'undefined') return NOOP_HANDLE

  ensureNavigateListener(nav)

  // Preserve the previous handle's original Vue Router history.state if a new
  // navigation supersedes an already-active indicator before it restored state.
  const previous = active
  const startedHref = window.location.href
  const savedHistoryState =
    window.history.state !== null
      ? window.history.state
      : previous && previous.startedHref === startedHref
        ? previous.savedHistoryState
        : null

  if (previous && !previous.settled) {
    previous.settled = true
    previous.resolve()
  }

  let resolvePending: () => void = () => {}
  const pending = new Promise<void>((resolve) => {
    resolvePending = resolve
  })

  const id = ++indicatorSeq
  const entry: ActiveIndicator = {
    id,
    startedHref,
    savedHistoryState,
    resolve: resolvePending,
    finished: Promise.resolve(),
    settled: false,
  }
  active = entry

  try {
    const result = nav.navigate(startedHref, {
      history: 'replace',
      info: {
        [INDICATOR_BRIDGE_KEY]: {
          pending,
          onBrowserStop: () => {
            if (!entry.settled && active?.id === id) {
              entry.settled = true
              active = null
              restoreHistoryState(entry)
              onBrowserStop()
            }
          },
        },
      } satisfies BridgePayload,
    })
    result.committed.catch(() => undefined)
    entry.finished = result.finished.catch(() => undefined)
  } catch {
    if (active?.id === id) active = null
    return NOOP_HANDLE
  }

  return {
    async stop() {
      if (entry.settled) return
      entry.settled = true
      entry.resolve()
      await entry.finished
      if (active?.id === id) {
        active = null
        restoreHistoryState(entry)
      }
    },
  }
}
