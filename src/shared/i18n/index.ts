import { createI18n } from 'vue-i18n'
import zhCN from './locales/zh-CN'
import enUS from './locales/en-US'
import type { Locale } from './types'

export const locales: Locale[] = ['zh-CN', 'en-US']
// 测试/SSR 环境可能没有浏览器 API，做容错探测。
const stored =
  typeof localStorage !== 'undefined'
    ? (localStorage.getItem('oj.locale') as Locale | null)
    : null
const browser =
  typeof navigator !== 'undefined' && navigator.language?.startsWith('en')
    ? 'en-US'
    : 'zh-CN'
export const i18n = createI18n({ legacy: false, locale: stored && locales.includes(stored) ? stored : browser, fallbackLocale: 'en-US', messages: { 'zh-CN': zhCN, 'en-US': enUS }, missingWarn: import.meta.env.DEV, fallbackWarn: import.meta.env.DEV })
