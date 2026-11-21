import { http, unwrapResponse } from '../../shared/api/http'

export type FavoriteCategory =
  | 'problem'
  | 'blog'
  | 'discussion'
  | 'contest'
  | 'team'
  | 'user'
  | 'submission'
  | 'other'

export type FavoriteItem = {
  path: string
  title: string
  category: FavoriteCategory
  savedAt: string
}

export type FavoriteList = {
  items: FavoriteItem[]
  total: number
  page: number
  pageSize: number
}

export type FavoriteQuery = {
  q?: string
  category?: FavoriteCategory
  sort: 'title' | 'time'
  order: 'asc' | 'desc'
  page: number
  pageSize: number
}

export function classifyFavoritePath(path: string): FavoriteCategory {
  const pathname = path.split(/[?#]/, 1)[0]
  if (/^\/(?:personal\/)?problems(?:\/|$)/.test(pathname)) return 'problem'
  if (/^\/(?:personal\/)?blogs(?:\/|$)/.test(pathname)) return 'blog'
  if (/^\/(?:personal\/)?discussions(?:\/|$)/.test(pathname))
    return 'discussion'
  if (/^\/(?:personal\/)?contests(?:\/|$)/.test(pathname)) return 'contest'
  if (/^\/(?:teams|team)(?:\/|$)/.test(pathname)) return 'team'
  if (/^\/(?:users|user)(?:\/|$)/.test(pathname)) return 'user'
  if (/^\/submissions(?:\/|$)/.test(pathname)) return 'submission'
  return 'other'
}

const sensitiveQueryKey =
  /(?:password|passwd|secret|credential|authorization|token|oauth|session|jwt)/i
const exactSensitiveQueryKey = /^(?:auth|code|authcode|fork)$/i
const routingQueryKey = /^(?:redirect|return|returnto|next|continue)$/i
const capabilityPath =
  /^\/(?:file-shares|team-invitations|contest-invitations|auth|oauth)(?:\/|$)/i

/** Restricts saved destinations to ordinary same-origin application routes. */
export function isSafeFavoritePath(path: string): boolean {
  if (!path.startsWith('/') || path.startsWith('//') || path.includes('\\'))
    return false
  if (
    new TextEncoder().encode(path).length > 2048 ||
    /[\u0000-\u001f\u007f]/.test(path)
  )
    return false
  let decodedPath: string
  try {
    decodedPath = decodeURIComponent(path.split(/[?#]/, 1)[0])
    // URLSearchParams is forgiving, so reject malformed escapes in all components.
    decodeURIComponent(path)
  } catch {
    return false
  }
  if (
    decodedPath.startsWith('//') ||
    decodedPath.includes('\\') ||
    /[\u0000-\u001f\u007f]/.test(decodedPath)
  )
    return false
  const decodedSegments = decodedPath.split('/')
  if (decodedSegments.some((segment) => segment === '.' || segment === '..'))
    return false
  const loweredPath = decodedPath.toLowerCase()
  if (
    capabilityPath.test(decodedPath) ||
    loweredPath === '/user/mine/favorites' ||
    decodedSegments.some(
      (segment) => segment.toLowerCase() === 'contest-invitations',
    )
  )
    return false
  const query = path.split('?', 2)[1]?.split('#', 1)[0] ?? ''
  const fragment = path.split('#', 2)[1] ?? ''
  try {
    for (const [component, isFragment] of [
      [query, false] as const,
      [fragment, true] as const,
    ]) {
      for (const entry of component.split('&')) {
        if (!entry) continue
        const [rawKey, rawValue = ''] = entry.split('=', 2)
        if (isFragment && !entry.includes('=')) continue
        const key = decodeURIComponent(rawKey.replace(/\+/g, ' '))
        const value = decodeURIComponent(rawValue.replace(/\+/g, ' '))
        if (
          sensitiveQueryKey.test(key) ||
          exactSensitiveQueryKey.test(key) ||
          routingQueryKey.test(key) ||
          /[\u0000-\u001f\u007f]/.test(value)
        )
          return false
        if (
          !isFragment &&
          loweredPath === '/submissions/temporary/new' &&
          key.toLowerCase() === 'fork'
        )
          return false
      }
    }
  } catch {
    return false
  }
  return true
}

export const favoritesApi = {
  status: (path: string) =>
    unwrapResponse<{ saved: boolean }>(
      http.get('/personal/favorites/status', { params: { path } }),
    ),
  save: (item: {
    path: string
    title: string
    category: FavoriteCategory
    saved: boolean
  }) =>
    unwrapResponse<{ saved: boolean; item?: FavoriteItem }>(
      http.put('/personal/favorites', item),
    ),
  list: (query: FavoriteQuery) =>
    unwrapResponse<FavoriteList>(http.get('/personal/favorites', { params: query })),
}
