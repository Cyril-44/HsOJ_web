import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { authApi } from '../api'
import type { User } from '../types'

export const useAuthStore = defineStore('auth', () => {
  const user = ref<User | null>(null)
  const isLoading = ref(false)
  const isAuthenticated = computed(() => user.value !== null)
  async function login(email: string, password: string) {
    isLoading.value = true
    try {
      const response = await authApi.login({ email, password })
      localStorage.setItem('oj.accessToken', response.accessToken)
      user.value = response.user
    } finally {
      isLoading.value = false
    }
  }
  async function register(email: string, password: string) {
    isLoading.value = true
    try {
      await authApi.register({ email, password })
      await login(email, password)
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
      logout()
    } finally {
      isLoading.value = false
    }
  }
  function logout() {
    user.value = null
    localStorage.removeItem('oj.accessToken')
  }
  return { user, isAuthenticated, isLoading, login, register, loadCurrentUser, logout }
})
