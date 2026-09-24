<script setup lang="ts">
import { useAuthStore } from '../features/auth/stores/auth'
const auth = useAuthStore()
import { useNotificationMessage } from '../shared/notifications/notifications'
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { discussionApi } from '../features/discussion/api'
import type { DiscussionListItem } from '../features/discussion/types'
import { getApiErrorMessage } from '../shared/api/http'

/**
 * 个人主页 · 我发布的讨论：authorId 过滤（契约已有），
 * 客户端按 authorId 兜底。讨论没有个人域，按作者归集。
 */
const route = useRoute()
const userId = computed(() => String(route.params.id ?? ''))
const isSelf = computed(() => auth.user?.id === userId.value)

const items = ref<DiscussionListItem[]>([])
const isLoading = ref(true)
const errorMessage = useNotificationMessage('error')

async function load() {
  isLoading.value = true
  errorMessage.value = ''
  try {
    const result = await discussionApi.list({ authorId: userId.value })
    items.value = result.items.filter((item) => item.authorId === userId.value)
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    isLoading.value = false
  }
}

onMounted(load)
</script>

<template>
  <section class="page">
    <div class="page-heading">
      <h1>
        {{
          isSelf
            ? $t('profile.tabs.discussions')
            : $t('profile.tabs.other.discussions')
        }}
      </h1>
      <RouterLink
        v-if="auth.user?.id === userId"
        class="primary"
        to="/discussions/new"
      >
        {{ $t('discussion.newThread') }}
      </RouterLink>
    </div>

    <div
      v-if="isLoading"
      class="card status-card"
    >
      {{ $t('common.loading') }}
    </div>
    <div
      v-else-if="items.length === 0"
      class="card status-card"
    >
      {{ $t('common.empty') }}
    </div>
    <div
      v-else
      class="card"
    >
      <RouterLink
        v-for="item in items"
        :key="item.id"
        class="creation-row"
        :to="`/discussions/${item.id}`"
      >
        <span>{{ item.title }}</span>
        <span class="muted">{{ $t('discussion.floorCount', { n: item.floorCount }) }}</span>
      </RouterLink>
    </div>
  </section>
</template>

<style scoped>
.creation-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 16px;
  text-decoration: none;
  border-bottom: 1px solid color-mix(in srgb, currentColor 8%, transparent);
}

.creation-row:last-child {
  border-bottom: none;
}

.creation-row:hover {
  background: color-mix(in srgb, currentColor 4%, transparent);
}
</style>
