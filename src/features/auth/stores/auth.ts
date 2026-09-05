import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import type { User } from '../types'

export const useAuthStore = defineStore('auth', () => {
  const user = ref<User | null>({ id: 'u1', username: 'demo', displayName: '演示用户' })
  const isAuthenticated = computed(() => user.value !== null)
  function logout() {
    user.value = null
    localStorage.removeItem('oj.accessToken')
  }
  return { user, isAuthenticated, logout }
})
