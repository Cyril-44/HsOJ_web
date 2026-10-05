import { describe, expect, it } from 'vitest'
import { IMPORT_MAX_BYTES, importHostById, importHosts } from './import-hosts'

describe('import host catalog', () => {
  it('每个站点都带跳转链接与品牌名；目录为纯展示（无浏览器直传适配器）', () => {
    expect(importHosts.length).toBeGreaterThan(0)
    for (const host of importHosts) {
      expect(host.siteUrl).toMatch(/^https:\/\//)
      expect(host.siteName).toBeTruthy()
      expect((host as { upload?: unknown }).upload).toBeUndefined()
    }
    expect(importHostById('pixeldrain').id).toBe('pixeldrain')
    expect(IMPORT_MAX_BYTES).toBe(200 * 1024 * 1024)
  })
})
