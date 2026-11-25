<script setup lang="ts">
import { useNotificationMessage } from '../shared/notifications/notifications'
import { useI18n } from 'vue-i18n'
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { authApi } from '../features/auth/api'
import { useAuthStore } from '../features/auth/stores/auth'
import type { PublicProfile } from '../features/auth/types'
import { getApiErrorMessage } from '../shared/api/http'
import AvatarImage from '../features/file/AvatarImage.vue'
import UserIdentity from '../shared/components/UserIdentity.vue'

const { t } = useI18n()
const route = useRoute()
const auth = useAuthStore()
const emit = defineEmits<{
  (event: 'profile-loaded', profile: PublicProfile): void
}>()
const userId = computed(() => route.params.id === 'mine' ? auth.user?.id ?? '' : String(route.params.id ?? ''))
const isSelf = computed(() => userId.value === auth.user?.id)
const profile = ref<PublicProfile | null>(null)
const isLoading = ref(true)
const errorMessage = useNotificationMessage('error')

async function load() {
  isLoading.value = true
  errorMessage.value = ''
  try {
    profile.value = await authApi.publicProfile(userId.value)
    emit('profile-loaded', profile.value)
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
    <template v-if="isLoading" />
    <div v-else-if="errorMessage" class="card status-card">
      <button class="primary" type="button" @click="load">
        {{ $t('common.retry') }}
      </button>
    </div>
    <article v-else-if="profile" class="card profile-card">
      <AvatarImage :key="profile.userId" :source="profile.avatarUrl" class="profile-avatar" alt="">
        <div class="profile-avatar placeholder-avatar" aria-hidden="true">{{ profile.displayName.slice(0, 1).toUpperCase() }}</div>
      </AvatarImage>
      <div>
        <div style="display: flex; align-items: center; flex-wrap: wrap; gap: 8px">
          <UserIdentity
            tag="h1"
            :user-id="profile.userId"
            :display-name="profile.displayName"
            :role="profile.role ?? 'user'"
            :tags="profile.tags ?? []"
            :link="false"
          />
        </div>
        <RouterLink
          v-if="!isSelf"
          class="secondary"
          :to="`/chat?user=${userId}`"
        >
          {{ $t('social.sendMessage') }}
        </RouterLink>
        <p v-if="isSelf" class="muted">
          {{ $t('profile.updatedAt') }}
          {{ new Date(profile.updatedAt).toLocaleString() }}
        </p>
        <blockquote class="profile-signature">
          {{ profile.signature || $t('team.noSignature') }}
        </blockquote>
        <p v-if="isSelf" class="pre-line">
          {{ profile.bio }}
        </p>
      </div>
    </article>
  </section>
</template>
