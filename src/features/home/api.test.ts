import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

describe('public Hitokoto request', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.stubGlobal('window', { location: { origin: 'https://oj.example' } })
    vi.stubEnv('VITE_HITOKOTO_API_URL', 'https://quotes.example/api?c=d')
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('uses the configured endpoint and omits site credentials and referrer', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(
        new Response(
          JSON.stringify({
            hitokoto: ' Hello ',
            from: ' Book ',
            from_who: null,
          }),
        ),
      )
    vi.stubGlobal('fetch', fetch)
    const { fetchHitokoto } = await import('./api')
    const signal = new AbortController().signal
    expect(await fetchHitokoto(signal)).toEqual({
      text: 'Hello',
      source: 'Book',
      author: '',
    })
    const [url, options] = fetch.mock.calls[0]
    expect(url.toString()).toBe('https://quotes.example/api?c=d&encode=json')
    expect(options).toEqual({
      signal,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    })
  })
  it.each(['<html>unavailable</html>', '{}', '{"hitokoto":" "}', 'null'])(
    'rejects unusable responses: %s',
    async (body) => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(body)))
      const { fetchHitokoto } = await import('./api')
      await expect(
        fetchHitokoto(new AbortController().signal),
      ).rejects.toThrow()
    },
  )
  it('rejects failed HTTP responses', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('{}', { status: 503 })),
    )
    const { fetchHitokoto } = await import('./api')
    await expect(fetchHitokoto(new AbortController().signal)).rejects.toThrow()
  })
})
