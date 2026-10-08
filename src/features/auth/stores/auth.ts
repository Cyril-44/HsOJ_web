import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { clearFileResources } from '../../../shared/files/resources'
import { authApi } from '../api'
import type { AuthResponse, RegisterRequest, User } from '../types'

export const useAuthStore = defineStore('auth', () => {
  const user = ref<User | null>(null)
  const isLoading = ref(false)
  const isAuthenticated = computed(() => user.value !== null)

  window.addEventListener('oj:session-expired', () => { user.value = null })

  function applyAuth(response: AuthResponse) {
    if (user.value?.id !== response.user.id) clearFileResources()
    localStorage.setItem('oj.accessToken', response.accessToken)
    user.value = response.user
  }

  async function login(email: string, password: string, captchaToken?: string) {
    isLoading.value = true
    try {
      applyAuth(await authApi.login({ email, password }, captchaToken))
    } finally {
      isLoading.value = false
    }
  }

  async function register(payload: RegisterRequest, captchaToken?: string) {
    isLoading.value = true
    try {
      applyAuth(await authApi.register(payload, captchaToken))
    } finally {
      isLoading.value = false
    }
  }

  async function loadCurrentUser() {
    if (!localStorage.getItem('oj.accessToken')) return
    isLoading.value = true
    try {
      user.value = await authApi.me()
    } catch {
      clearFileResources()
      user.value = null
      localStorage.removeItem('oj.accessToken')
    } finally {
      isLoading.value = false
    }
  }

  async function logout() {
    clearFileResources()
    try {
      await authApi.logout()
    } finally {
      clearFileResources()
      user.value = null
      localStorage.removeItem('oj.accessToken')
    }
  }

  return {
    user,
    isAuthenticated,
    isLoading,
    login,
    register,
    loadCurrentUser,
    logout,
    applyAuth,
  }
})
