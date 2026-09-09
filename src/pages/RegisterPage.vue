<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { useAuthStore } from '../features/auth/stores/auth'
import { getApiErrorMessage } from '../shared/api/http'

const router = useRouter()
const auth = useAuthStore()
const displayName = ref('')
const email = ref('')
const password = ref('')
const confirmPassword = ref('')
const captchaToken = ref(sessionStorage.getItem('oj.recaptchaToken') ?? '')
const errorMessage = ref('')

async function register() {
  errorMessage.value = ''
  if (!displayName.value.trim() || !email.value || !password.value) {
    errorMessage.value = '请完整填写显示名称、邮箱和密码'
    return
  }
  if (password.value.length < 12) {
    errorMessage.value = '密码长度至少 12 位'
    return
  }
  if (password.value !== confirmPassword.value) {
    errorMessage.value = '两次输入的密码不一致'
    return
  }
  sessionStorage.setItem('oj.recaptchaToken', captchaToken.value.trim())
  try {
    await auth.register({
      displayName: displayName.value.trim(),
      email: email.value,
      password: password.value,
    })
    await router.push('/problems')
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error, '注册失败')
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
        显示名称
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
        <small class="muted">至少 12 位，最多 72 位</small>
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
      <label>
        reCAPTCHA Token（可选）
        <input
          v-model="captchaToken"
          type="password"
          autocomplete="off"
          placeholder="服务端策略要求时填写"
        >
      </label>
      <button
        class="primary"
        type="submit"
        :disabled="auth.isLoading"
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
