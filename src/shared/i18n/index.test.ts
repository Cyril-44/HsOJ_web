import { describe, expect, it } from 'vitest'
import zhCN from './locales/zh-CN'
import enUS from './locales/en-US'

describe('i18n resources', () => {
  it('contains the supported locale domains', () => {
    expect(Object.keys(zhCN)).toEqual(Object.keys(enUS))
    expect(zhCN.nav.home).toBe('首页')
    expect(zhCN.common.toggleTheme).toBe('切换明暗主题')
    expect(enUS.nav.sideMode).toBe('Use side navigation')
    expect(zhCN.auth.register).toBe('注册')
    expect(enUS.auth.register).toBe('Register')
    expect(zhCN.nav.pin).toBe('固定侧边栏')
    expect(enUS.nav.unpin).toBe('Unpin sidebar')
  })
})
