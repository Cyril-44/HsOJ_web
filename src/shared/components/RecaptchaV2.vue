<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import {
  isRecaptchaV2Configured,
  recaptchaV2SiteKey,
} from '../domain/useRecaptcha'

/**
 * reCAPTCHA v2 Checkbox（显式渲染）。
 * 用于登录、注册与后台敏感操作（openapi x-hsoj-recaptcha: v2_checkbox）。
 * 勾选成功后 emit('verified', token)，token 由调用方随表单提交。
 */
const emit = defineEmits<{
  verified: [token: string]
  expired: []
}>()

const container = ref<HTMLDivElement | null>(null)
const isFailed = ref(false)
let widgetId: number | null = null

onMounted(async () => {
  if (!isRecaptchaV2Configured() || !container.value) return
  try {
    // v2 与 v3 脚本互斥（render 参数不同），v2 用 onload 显式回调加载。
    window.__hsojRecaptchaOnload = () => {
      const grecaptcha = window.grecaptcha
      if (!container.value || typeof grecaptcha?.render !== 'function') {
        isFailed.value = true
        return
      }
      widgetId = grecaptcha.render(container.value, {
        sitekey: recaptchaV2SiteKey(),
        callback: (token: string) => emit('verified', token),
        'expired-callback': () => emit('expired'),
      })
    }
    const script = document.createElement('script')
    script.src =
      'https://www.google.com/recaptcha/api.js?onload=__hsojRecaptchaOnload&render=explicit'
    script.async = true
    script.defer = true
    document.head.appendChild(script)
  } catch {
    isFailed.value = true
  }
})

onBeforeUnmount(() => {
  if (widgetId !== null && typeof window.grecaptcha?.reset === 'function') {
    window.grecaptcha.reset(widgetId)
  }
})

function reset() {
  if (widgetId !== null && typeof window.grecaptcha?.reset === 'function') {
    window.grecaptcha.reset(widgetId)
  }
}

defineExpose({ reset })
</script>

<template>
  <div
    v-if="isRecaptchaV2Configured()"
    class="recaptcha-v2"
  >
    <div ref="container" />
    <p
      v-if="isFailed"
      class="muted"
    >
      {{ $t('captcha.loadFailed') }}
    </p>
  </div>
  <p
    v-else
    class="muted"
  >
    {{ $t('captcha.notConfigured') }}
  </p>
</template>
