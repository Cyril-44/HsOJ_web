import type { AxiosResponse } from 'axios'

export type HttpPrefetchOutcome =
  | { ok: true; response: AxiosResponse }
  | { ok: false; error: unknown }

type HandoffEntry<T> = {
  promise: Promise<T>
  createdAt: number
}

const HANDOFF_TTL_MS = 5_000

const httpHandoff = new Map<string, HandoffEntry<HttpPrefetchOutcome>>()
const customHandoff = new Map<string, HandoffEntry<unknown>>()

/**
 * Normalize a GET URI (path + sorted query params) so prefetch calls and page
 * component calls always map to the exact same key regardless of param order.
 */
export function normalizePrefetchKey(rawUri: string): string {
  try {
    const parsed = new URL(rawUri, 'http://prefetch.local')
    const entries = [...parsed.searchParams.entries()].sort((a, b) =>
      a[0] === b[0] ? a[1].localeCompare(b[1]) : a[0].localeCompare(b[0]),
    )
    const search = new URLSearchParams(entries).toString()
    return search ? `${parsed.pathname}?${search}` : parsed.pathname
  } catch {
    return rawUri
  }
}

function isFresh(createdAt: number): boolean {
  return Date.now() - createdAt <= HANDOFF_TTL_MS
}

export function registerHttpPrefetch(
  key: string,
  promise: Promise<HttpPrefetchOutcome>,
) {
  httpHandoff.set(key, { promise, createdAt: Date.now() })
}

export function consumeHttpPrefetch(
  key: string,
): Promise<HttpPrefetchOutcome> | null {
  const entry = httpHandoff.get(key)
  if (!entry) return null
  httpHandoff.delete(key)
  return isFresh(entry.createdAt) ? entry.promise : null
}

export function deleteHttpPrefetch(
  key: string,
  expectedPromise?: Promise<HttpPrefetchOutcome>,
) {
  const entry = httpHandoff.get(key)
  if (!entry) return
  if (expectedPromise && entry.promise !== expectedPromise) return
  httpHandoff.delete(key)
}

export function registerCustomPrefetch<T>(key: string, promise: Promise<T>) {
  customHandoff.set(key, { promise, createdAt: Date.now() })
}

export function consumeCustomPrefetch<T>(key: string): Promise<T> | null {
  const entry = customHandoff.get(key)
  if (!entry) return null
  customHandoff.delete(key)
  return isFresh(entry.createdAt) ? (entry.promise as Promise<T>) : null
}

export function deleteCustomPrefetch(
  key: string,
  expectedPromise?: Promise<unknown>,
) {
  const entry = customHandoff.get(key)
  if (!entry) return
  if (expectedPromise && entry.promise !== expectedPromise) return
  customHandoff.delete(key)
}

export function clearRoutePrefetch() {
  httpHandoff.clear()
  customHandoff.clear()
}
