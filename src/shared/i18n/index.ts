import { createI18n } from 'vue-i18n'
import zhCN from './locales/zh-CN'
import enUS from './locales/en-US'
import type { Locale } from './types'

export const locales: Locale[] = ['zh-CN', 'en-US']
const stored = localStorage.getItem('oj.locale') as Locale | null
const browser = navigator.language.startsWith('en') ? 'en-US' : 'zh-CN'
export const i18n = createI18n({ legacy: false, locale: stored && locales.includes(stored) ? stored : browser, fallbackLocale: 'en-US', messages: { 'zh-CN': zhCN, 'en-US': enUS }, missingWarn: import.meta.env.DEV, fallbackWarn: import.meta.env.DEV })
