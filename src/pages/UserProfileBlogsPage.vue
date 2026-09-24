<script setup lang="ts">
import { useAuthStore } from '../features/auth/stores/auth'
const auth = useAuthStore()
import { useNotificationMessage } from '../shared/notifications/notifications'
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { postApi } from '../features/article/api'
import type { PostListItem } from '../features/article/types'
import { getApiErrorMessage } from '../shared/api/http'

/**
 * 个人主页 · 我写的博客：authorId 过滤（契约已有）+ 客户端兜底。
 */
const route = useRoute()
const userId = computed(() => String(route.params.id ?? ''))
const isSelf = computed(() => auth.user?.id === userId.value)

const items = ref<PostListItem[]>([])
const isLoading = ref(true)
const errorMessage = useNotificationMessage('error')

async function load() {
  isLoading.value = true
  errorMessage.value = ''
  try {
    const result = await postApi.list({ authorId: userId.value })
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
            ? $t('profile.tabs.blogs')
            : $t('profile.tabs.other.blogs')
        }}
      </h1>
      <RouterLink
        v-if="auth.user?.id === userId"
        class="primary"
        to="/personal/blogs/new"
      >
        {{ $t('blog.newPost') }}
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
        :to="`/blogs/${item.slug}`"
      >
        <span>{{ item.title }}</span>
        <span class="muted">
          {{ $t('blog.commentCount', { n: item.commentCount ?? 0 }) }}
        </span>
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
