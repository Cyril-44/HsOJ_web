import { computed, onMounted, ref } from 'vue'
import {
  findRecaptchaOperation,
  loadRecaptchaSettings,
  recaptchaSettings,
} from './recaptcha-settings'
import { isRecaptchaV2Configured } from './useRecaptcha'

export function useRecaptchaV2Policy(path: '/auth/login' | '/auth/register') {
  const failed = ref(false)
  const loading = ref(isRecaptchaV2Configured() && !recaptchaSettings.value)
  const required = computed(() => {
    if (!isRecaptchaV2Configured()) return false
    const settings = recaptchaSettings.value
    if (!settings) return true
    const op = findRecaptchaOperation(settings, path, 'POST')
    return (
      settings.deploymentEnabled &&
      op?.captcha?.version === 2 &&
      settings.revision.enabled[op.operationId] === true
    )
  })
  async function reload() {
    loading.value = true
    failed.value = false
    try {
      await loadRecaptchaSettings(true)
    } catch {
      failed.value = true
    } finally {
      loading.value = false
    }
  }
  onMounted(() => {
    if (isRecaptchaV2Configured()) void reload()
  })
  return { required, loading, failed, reload }
}
