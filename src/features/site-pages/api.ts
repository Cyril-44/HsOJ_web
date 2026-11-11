import axios from 'axios'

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

export async function fetchSitePage(
  page: SitePageSlug,
  locale: 'zh-CN' | 'en-US',
  signal: AbortSignal,
): Promise<SitePage> {
  // Public content must not trigger auth refresh or CAPTCHA request policy.
  const response = await axios.get<unknown>(
    `${apiBaseUrl}/site-pages/${page}`,
    { params: { locale }, signal },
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
