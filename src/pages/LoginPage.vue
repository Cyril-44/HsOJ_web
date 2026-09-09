<script setup lang="ts">
import { ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '../features/auth/stores/auth'
import { getApiErrorMessage } from '../shared/api/http'

const router = useRouter()
const route = useRoute()
const auth = useAuthStore()
const email = ref('')
const password = ref('')
const captchaToken = ref(sessionStorage.getItem('oj.recaptchaToken') ?? '')
const errorMessage = ref('')

async function login() {
  errorMessage.value = ''
  if (!email.value || !password.value) {
    errorMessage.value = '请输入邮箱和密码'
    return
  }
  sessionStorage.setItem('oj.recaptchaToken', captchaToken.value.trim())
  try {
    await auth.login(email.value, password.value)
    const redirect = route.query.redirect
    await router.push(
      typeof redirect === 'string' && redirect.startsWith('/')
        ? redirect
        : '/problems',
    )
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error, '登录失败')
  }
}
</script>

<template>
  <section class="login-card">
    <div>
      <p class="eyebrow">
        HsOJ
      </p>
      <h1>{{ $t('auth.loginTitle') }}</h1>
    </div>
    <p
      v-if="errorMessage"
      class="error-message"
      role="alert"
    >
      {{ errorMessage }}
    </p>
    <form @submit.prevent="login">
      <label>
        {{ $t('auth.email') }}
        <input
          v-model="email"
          type="email"
          autocomplete="email"
          required
        >
      </label>
      <label>
        {{ $t('auth.password') }}
        <input
          v-model="password"
          type="password"
          autocomplete="current-password"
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
        {{ auth.isLoading ? $t('common.loading') : $t('common.login') }}
      </button>
      <RouterLink
        class="secondary-action"
        to="/register"
      >
        {{
          $t('auth.register')
        }}
      </RouterLink>
    </form>
  </section>
</template>
