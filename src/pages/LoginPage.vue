<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { useAuthStore } from '../features/auth/stores/auth'
import axios from 'axios'

const router = useRouter()
const auth = useAuthStore()
const email = ref('')
const password = ref('')
const errorMessage = ref('')

async function login() {
  errorMessage.value = ''
  if (!email.value || !password.value) {
    errorMessage.value = 'auth.required'
    return
  }
  try {
    await auth.login(email.value, password.value)
    await router.push('/problems')
  } catch (error: unknown) {
    errorMessage.value = axios.isAxiosError(error) && error.response?.status === 401
      ? 'auth.invalid'
      : 'errors.server'
  }
}
</script>
<template>
  <section class="login-card">
    <h1>{{ $t('auth.loginTitle') }}</h1>
    <p v-if="errorMessage" class="error-message">{{ $t(errorMessage) }}</p>
    <form @submit.prevent="login">
      <label>
        {{ $t('auth.email') }}
        <input v-model="email" type="email" autocomplete="email" required />
      </label>
      <label>
        {{ $t('auth.password') }}
        <input v-model="password" type="password" autocomplete="current-password" required />
      </label>
      <button class="primary" type="submit" :disabled="auth.isLoading">
        {{ auth.isLoading ? $t('common.loading') : $t('common.login') }}
      </button>
      <RouterLink class="secondary-action" to="/register">{{ $t('auth.register') }}</RouterLink>
    </form>
  </section>
</template>
