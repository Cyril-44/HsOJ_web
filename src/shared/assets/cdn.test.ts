import { afterEach, describe, expect, it, vi } from 'vitest'
import origins from './cdn-origins.json'
import { cdnProvider, getAssetCdn, selectAssetCdn } from './cdn'

describe('asset CDN selector', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    vi.resetModules()
  })

  it('keeps local development builds independent of CDN preferences', () => {
    selectAssetCdn('cdnjs')

    expect(getAssetCdn()).toBeUndefined()
    expect(cdnProvider.value).toBeUndefined()
  })

  it('provides the fixed origins for supported providers', () => {
    expect(origins).toEqual({
      cdnjs: 'https://cdnjs.cloudflare.com/ajax/libs',
      jsdelivr: 'https://cdn.jsdelivr.net/npm',
      unpkg: 'https://unpkg.com',
      zstatic: 'https://s4.zstatic.net/npm',
    })
  })

  it('defaults production CDN mode to CDNJS and restores persisted ZStatic', async () => {
    const values = new Map<string, string>()
    vi.stubEnv('PROD', true)
    vi.stubEnv('VITE_ASSET_MODE', 'cdn')
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    })

    let cdn = await import('./cdn')
    expect(cdn.getAssetCdn()).toBe('cdnjs')
    cdn.selectAssetCdn('zstatic')

    vi.resetModules()
    cdn = await import('./cdn')
    expect(cdn.getAssetCdn()).toBe('zstatic')
  })

  it('ignores stored CDN preferences in production local mode', async () => {
    vi.stubEnv('PROD', true)
    vi.stubEnv('VITE_ASSET_MODE', 'local')
    vi.stubGlobal('localStorage', {
      getItem: () => 'zstatic',
      setItem: vi.fn(),
      removeItem: vi.fn(),
    })

    const cdn = await import('./cdn')
    expect(cdn.getAssetCdn()).toBeUndefined()
  })
})
