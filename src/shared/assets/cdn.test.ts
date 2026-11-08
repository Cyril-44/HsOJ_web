import { describe, expect, it } from 'vitest'
import origins from './cdn-origins.json'
import {
  cdnProvider,
  getAssetCdn,
  selectAssetCdn,
} from './cdn'

describe('asset CDN selector', () => {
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
})
