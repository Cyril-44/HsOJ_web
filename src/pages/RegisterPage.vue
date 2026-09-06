<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import axios from 'axios'
import { useAuthStore } from '../features/auth/stores/auth'

const router = useRouter()
const auth = useAuthStore()
const email = ref('')
const password = ref('')
const confirmPassword = ref('')
const errorMessage = ref('')

async function register() {
  errorMessage.value = ''
  if (!email.value || !password.value) {
    errorMessage.value = 'auth.required'
    return
  }
  if (password.value !== confirmPassword.value) {
    errorMessage.value = 'auth.passwordMismatch'
    return
  }
  try {
    await auth.register(email.value, password.value)
    await router.push('/problems')
  } catch (error: unknown) {
    errorMessage.value = axios.isAxiosError(error) && error.response?.status === 409
      ? 'auth.emailExists'
      : 'errors.server'
  }
}
</script>
<template>
  <section class="login-card">
    <h1>{{ $t('auth.registerTitle') }}</h1>
    <p v-if="errorMessage" class="error-message">{{ $t(errorMessage) }}</p>
    <form @submit.prevent="register">
      <label>
        {{ $t('auth.email') }}
        <input v-model="email" type="email" autocomplete="email" required />
      </label>
      <label>
        {{ $t('auth.password') }}
        <input v-model="password" type="password" autocomplete="new-password" required />
      </label>
      <label>
        {{ $t('auth.confirmPassword') }}
        <input v-model="confirmPassword" type="password" autocomplete="new-password" required />
      </label>
      <button class="primary" type="submit" :disabled="auth.isLoading">
        {{ auth.isLoading ? $t('common.loading') : $t('auth.register') }}
      </button>
      <RouterLink class="secondary-action" to="/login">{{ $t('auth.backToLogin') }}</RouterLink>
    </form>
  </section>
</template>
