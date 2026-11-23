import axios from 'axios'
import { http, unwrapResponse } from '../../shared/api/http'
import { pageTransition } from '../../shared/navigation/page-transition'
import { consumeCustomPrefetch } from '../../shared/navigation/prefetch-handoff'
import type { SiteHome } from './types'

const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL?.trim() || 'http://localhost:8080').replace(/\/+$/, '')

export type SitePageSlug =
  | 'about'
  | 'terms-of-service'
  | 'privacy-policy'
  | 'disclaimer'

export interface SitePage {
  title: string
  body: string
}

export type { SiteHome } from './types'

export const siteHomeApi = {
  get: () => unwrapResponse<SiteHome>(http.get('/site-pages/home')),
  update: (payload: SiteHome & { reason: string }) =>
    unwrapResponse<SiteHome>(http.patch('/admin/site-pages/home', payload)),
}

export function sitePagePrefetchKey(
  page: SitePageSlug,
  locale: 'zh-CN' | 'en-US',
): string {
  return `site-page:${page}:${locale}`
}

export async function fetchSitePage(
  page: SitePageSlug,
  locale: 'zh-CN' | 'en-US',
  signal: AbortSignal,
  options?: { skipHandoff?: boolean },
): Promise<SitePage> {
  if (!options?.skipHandoff) {
    const handoff = consumeCustomPrefetch<SitePage>(
      sitePagePrefetchKey(page, locale),
    )
    if (handoff) return handoff
  }
  // Public content must not trigger auth refresh or CAPTCHA request policy.
  const url = `${apiBaseUrl}/site-pages/${page}`
  const response = await pageTransition.trackRequestPromise(
    axios.get<unknown>(url, { params: { locale }, signal }),
    `/site-pages/${page}`,
    'GET',
  )
  const value = response.data
  const payload =
    typeof value === 'object' && value !== null && 'data' in value
      ? (value as { data: SitePage }).data
      : (value as SitePage)
  if (
    typeof payload?.title !== 'string' ||
    typeof payload?.body !== 'string'
  ) {
    throw new Error('Invalid site page response')
  }
  return payload
}
