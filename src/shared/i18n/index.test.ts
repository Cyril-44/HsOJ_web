import { describe, expect, it } from 'vitest'
import { createI18n } from 'vue-i18n'
import zhCN from './locales/zh-CN'
import enUS from './locales/en-US'

function messageKeys(value: unknown): string[] {
  return Object.entries(value ?? {}).flatMap(([key, item]) =>
    item && typeof item === 'object'
      ? messageKeys(item).map((childKey) => `${key}.${childKey}`)
      : [key],
  )
}

describe('i18n resources', () => {
  it('contains the supported locale domains', () => {
    expect(messageKeys(zhCN)).toEqual(messageKeys(enUS))
    expect(zhCN.nav.home).toBe('首页')
    expect(zhCN.common.toggleTheme).toBe('切换明暗主题')
    expect(enUS.nav.sideMode).toBe('Use side navigation')
    expect(zhCN.auth.register).toBe('注册')
    expect(enUS.auth.register).toBe('Register')
    expect(zhCN.nav.expandSidebar).toBeDefined()
    expect(enUS.nav.collapseSidebar).toBeDefined()
  })

  it('compiles and translates every locale key cleanly under vue-i18n v11', () => {
    const instance = createI18n({
      legacy: false,
      locale: 'zh-CN',
      fallbackLocale: 'en-US',
      messages: { 'zh-CN': zhCN, 'en-US': enUS },
      missingWarn: false,
      fallbackWarn: false,
    })
    const keysByLocale = {
      'zh-CN': messageKeys(zhCN),
      'en-US': messageKeys(enUS),
    } as const

    for (const locale of ['zh-CN', 'en-US'] as const) {
      instance.global.locale.value = locale
      for (const key of keysByLocale[locale]) {
        expect(() => instance.global.t(key)).not.toThrow()
      }
    }

    instance.global.locale.value = 'zh-CN'
    expect(instance.global.t('validation.emailInvalid')).toBe(
      '邮箱格式不正确（应为 name@example.com）',
    )
    expect(instance.global.t('validation.slugInvalid')).toContain('{1,127}')

    instance.global.locale.value = 'en-US'
    expect(instance.global.t('validation.emailInvalid')).toBe(
      'Invalid email address (expected name@example.com)',
    )
    expect(instance.global.t('validation.slugInvalid')).toContain('{1,127}')
  })
})
