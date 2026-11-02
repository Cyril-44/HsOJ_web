<script setup lang="ts">
import { useNotificationMessage } from '../shared/notifications/notifications'
import { useI18n } from 'vue-i18n'
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { authApi } from '../features/auth/api'
import { useAuthStore } from '../features/auth/stores/auth'
import type { PublicProfile } from '../features/auth/types'
import { getApiErrorMessage } from '../shared/api/http'

const { t } = useI18n()
const route = useRoute()
const auth = useAuthStore()
const userId = computed(() => String(route.params.id ?? ''))
const profile = ref<PublicProfile | null>(null)
const isLoading = ref(true)
const errorMessage = useNotificationMessage('error')

async function load() {
  isLoading.value = true
  errorMessage.value = ''
  try {
    profile.value = await authApi.publicProfile(userId.value)
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(
      error,
      t('profile.notFoundOrInvisible'),
    )
  } finally {
    isLoading.value = false
  }
}

onMounted(load)
</script>

<template>
  <section class="page">
    <div
      v-if="isLoading"
      class="card status-card"
    >
      {{ $t('common.loading') }}
    </div>
    <div
      v-else-if="errorMessage"
      class="card status-card"
    >
      <button
        class="primary"
        type="button"
        @click="load"
      >
        {{ $t('common.retry') }}
      </button>
    </div>
    <article
      v-else-if="profile"
      class="card profile-card"
    >
      <img
        v-if="profile.avatarUrl"
        :src="profile.avatarUrl"
        alt=""
        class="profile-avatar"
      >
      <div
        v-else
        class="profile-avatar placeholder-avatar"
        aria-hidden="true"
      >
        {{ profile.displayName.slice(0, 1).toUpperCase() }}
      </div>
      <div>
        <h1>{{ profile.displayName }}</h1>
        <RouterLink
          v-if="userId!==auth.user?.id"
          class="secondary"
          :to="`/chat?user=${userId}`"
        >
          {{ $t('social.sendMessage') }}
        </RouterLink>
        <p class="muted">
          {{ $t('profile.updatedAt') }}
          {{ new Date(profile.updatedAt).toLocaleString() }}
        </p>
        <blockquote
          v-if="profile.signature"
          class="profile-signature"
        >
          {{ profile.signature }}
        </blockquote>
        <p class="pre-line">
          {{ profile.bio }}
        </p>
      </div>
    </article>
  </section>
</template>
