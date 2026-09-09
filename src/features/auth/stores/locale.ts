import { defineStore } from 'pinia'
import { ref } from 'vue'
import type { Locale } from '../../../shared/i18n/types'
export const useLocaleStore = defineStore('locale', () => {
  const locale = ref<Locale>('zh-CN')
  return { locale }
})
