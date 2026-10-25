export type Hitokoto = { text: string; source: string; author: string }

const endpoint =
  import.meta.env.VITE_HITOKOTO_API_URL?.trim() || 'https://v1.hitokoto.cn/'

/** Public third-party request: never use the authenticated HsOJ HTTP client. */
export async function fetchHitokoto(signal: AbortSignal): Promise<Hitokoto> {
  const url = new URL(endpoint, window.location.origin)
  if (
    !['https:', 'http:'].includes(url.protocol) ||
    url.username ||
    url.password
  ) {
    throw new Error('Invalid Hitokoto endpoint')
  }
  url.searchParams.set('encode', 'json')
  const response = await fetch(url, {
    signal,
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
  })
  if (!response.ok) throw new Error('Hitokoto unavailable')
  const data: unknown = await response.json()
  if (
    !data ||
    typeof data !== 'object' ||
    !('hitokoto' in data) ||
    typeof data.hitokoto !== 'string' ||
    !data.hitokoto.trim()
  ) {
    throw new Error('Invalid Hitokoto response')
  }
  return {
    text: data.hitokoto.trim(),
    source:
      'from' in data && typeof data.from === 'string' ? data.from.trim() : '',
    author:
      'from_who' in data && typeof data.from_who === 'string'
        ? data.from_who.trim()
        : '',
  }
}
