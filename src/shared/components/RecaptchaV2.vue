<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import {
  isRecaptchaV2Configured,
  recaptchaV2SiteKey,
  loadGrecaptcha,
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

let disposed = false
async function renderWidget() {
  if (!isRecaptchaV2Configured() || !container.value) return
  isFailed.value = false
  try {
    const api = await loadGrecaptcha()
    if (disposed || !container.value) return
    widgetId = api.render(container.value, {
      sitekey: recaptchaV2SiteKey(),
      callback: (token) => {
        if (!disposed) {
          isFailed.value = false
          emit('verified', token)
        }
      },
      'expired-callback': () => emit('expired'),
      'error-callback': () => {
        isFailed.value = true
        emit('expired')
      },
    })
  } catch {
    if (!disposed) {
      isFailed.value = true
      emit('expired')
    }
  }
}
onMounted(renderWidget)
onBeforeUnmount(() => {
  disposed = true
  reset()
})

function retry() {
  if (widgetId === null) void renderWidget()
  else {
    isFailed.value = false
    reset()
  }
}

function reset() {
  emit('expired')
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
      <button
        type="button"
        @click="retry"
      >
        {{ $t('captcha.retry') }}
      </button>
    </p>
  </div>
  <p
    v-else
    class="muted"
  >
    {{ $t('captcha.notConfigured') }}
  </p>
</template>
