<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { useAuthStore } from '../features/auth/stores/auth'
import { getApiErrorMessage } from '../shared/api/http'

import RecaptchaV2 from '../shared/components/RecaptchaV2.vue'
import { isRecaptchaV2Configured } from '../shared/domain/useRecaptcha'

const captchaToken = ref('')
const captchaRef = ref<InstanceType<typeof RecaptchaV2> | null>(null)
const captchaReady = computed(() => !isRecaptchaV2Configured() || !!captchaToken.value)

const { t } = useI18n()
const router = useRouter()
const auth = useAuthStore()
const displayName = ref('')
const email = ref('')
const password = ref('')
const confirmPassword = ref('')
const errorMessage = ref('')

async function register() {
  if (auth.isLoading || !captchaReady.value) return
  errorMessage.value = ''
  if (!displayName.value.trim() || !email.value || !password.value) {
    errorMessage.value = t('auth.registerFieldsRequired')
    return
  }
  if (password.value.length < 12) {
    errorMessage.value = t('auth.passwordMin')
    return
  }
  if (password.value !== confirmPassword.value) {
    errorMessage.value = t('auth.passwordMismatch')
    return
  }
  try {
    await auth.register({
      displayName: displayName.value.trim(),
      email: email.value,
      password: password.value,
    }, captchaToken.value)
    await router.push('/problems')
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error, t('auth.registerFailed'))
  } finally {
    captchaRef.value?.reset()
    captchaToken.value = ''
  }
}
</script>

<template>
  <section class="login-card">
    <div>
      <p class="eyebrow">
        HsOJ
      </p>
      <h1>{{ $t('auth.registerTitle') }}</h1>
    </div>
    <p
      v-if="errorMessage"
      class="error-message"
      role="alert"
    >
      {{ errorMessage }}
    </p>
    <form @submit.prevent="register">
      <label>
        {{ $t('auth.displayName') }}
        <input
          v-model="displayName"
          autocomplete="nickname"
          required
          maxlength="128"
        >
      </label>
      <label>
        {{ $t('auth.email') }}
        <input
          v-model="email"
          type="email"
          autocomplete="email"
          required
          maxlength="320"
        >
      </label>
      <label>
        {{ $t('auth.password') }}
        <input
          v-model="password"
          type="password"
          autocomplete="new-password"
          required
          minlength="12"
          maxlength="72"
        >
        <small class="muted">{{ $t('auth.passwordHint') }}</small>
      </label>
      <label>
        {{ $t('auth.confirmPassword') }}
        <input
          v-model="confirmPassword"
          type="password"
          autocomplete="new-password"
          required
          minlength="12"
        >
      </label>
      <RecaptchaV2
        ref="captchaRef"
        @verified="(token) => captchaToken = token"
        @expired="captchaToken = ''"
      />
      <button
        class="primary"
        type="submit"
        :disabled="auth.isLoading || !captchaReady"
      >
        {{ auth.isLoading ? $t('common.loading') : $t('auth.register') }}
      </button>
      <RouterLink
        class="secondary-action"
        to="/login"
      >
        {{
          $t('auth.backToLogin')
        }}
      </RouterLink>
    </form>
  </section>
</template>
