import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { locales } from './index'
import type { Locale } from './types'

export function useLocale() {
  const { locale } = useI18n()
  const current = computed(() => locale.value as Locale)
  function setLocale(next: Locale) {
    if (!locales.includes(next)) return
    locale.value = next
    localStorage.setItem('oj.locale', next)
    document.documentElement.lang = next
  }
  return { locale: current, locales, setLocale }
}
