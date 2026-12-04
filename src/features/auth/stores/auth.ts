import { computed, ref } from 'vue'
import { isAxiosError } from 'axios'
import { defineStore } from 'pinia'
import { clearFileResources } from '../../../shared/files/resources'
import { authApi } from '../api'
import { refreshAccessToken } from '../../../shared/api/http'
import { sameAuthSession } from '../../../shared/auth/token'
import type { AuthResponse, RegisterRequest, User } from '../types'

export const useAuthStore = defineStore('auth', () => {
  const user = ref<User | null>(null)
  const currentUserLoaded = ref(false)
  const isLoading = ref(false)
  const registrationEnabled = ref<boolean | null>(null)
  const capabilitiesError = ref(false)
  async function loadCapabilities() {
    capabilitiesError.value = false
    try {
      registrationEnabled.value = (
        await authApi.capabilities()
      ).registrationEnabled
    } catch {
      registrationEnabled.value = null
      capabilitiesError.value = true
    }
  }
  const isAuthenticated = computed(() => user.value !== null)
  let currentUserPromise: Promise<void> | null = null
  let sessionChecked = false

  window.addEventListener('oj:session-expired', () => {
    user.value = null
    currentUserLoaded.value = false
  })
  window.addEventListener('storage', (event) => {
    if (
      event.key === null ||
      (event.key === 'oj.accessToken' &&
        !sameAuthSession(event.oldValue, event.newValue))
    ) {
      user.value = null
      currentUserLoaded.value = false
      if (event.newValue) void loadCurrentUser()
    }
  })

  function applyAuth(response: AuthResponse) {
    if (user.value?.id !== response.user.id) clearFileResources()
    localStorage.setItem('oj.accessToken', response.accessToken)
    user.value = response.user
    currentUserLoaded.value = false
  }

  async function login(email: string, password: string, captchaToken?: string) {
    isLoading.value = true
    try {
      applyAuth(await authApi.login({ email, password }, captchaToken))
      if (user.value?.role === 'moderator') await loadCurrentUser()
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
    if (currentUserPromise) return currentUserPromise
    if (sessionChecked && !localStorage.getItem('oj.accessToken')) return
    currentUserPromise = (async () => {
      isLoading.value = true
      try {
        if (!localStorage.getItem('oj.accessToken')) await refreshAccessToken()
        const token = localStorage.getItem('oj.accessToken')
        const currentUser = await authApi.me()
        if (sameAuthSession(token, localStorage.getItem('oj.accessToken'))) {
          user.value = currentUser
          currentUserLoaded.value = true
        }
        sessionChecked = true
      } catch (cause) {
        // Network errors keep the persisted session; only a rejected refresh
        // clears it in the shared HTTP layer.
        if (!localStorage.getItem('oj.accessToken')) user.value = null
        sessionChecked = isAxiosError(cause) && cause.response?.status === 401
      } finally {
        isLoading.value = false
      }
    })()
    try {
      await currentUserPromise
    } finally {
      currentUserPromise = null
    }
  }

  async function logout() {
    clearFileResources()
    try {
      await authApi.logout()
    } finally {
      clearFileResources()
      user.value = null
      currentUserLoaded.value = false
      localStorage.removeItem('oj.accessToken')
      sessionChecked = true
    }
  }

  return {
    user,
    currentUserLoaded,
    isAuthenticated,
    isLoading,
    registrationEnabled,
    capabilitiesError,
    loadCapabilities,
    login,
    register,
    loadCurrentUser,
    logout,
    applyAuth,
  }
})
