<script setup lang="ts">
import { useAuthStore } from '../features/auth/stores/auth'
const auth = useAuthStore()
import { useNotificationMessage } from '../shared/notifications/notifications'
import { computed, onMounted, watch } from 'vue'
import { useRoute } from 'vue-router'
import { discussionApi } from '../features/discussion/api'
import type { DiscussionListItem } from '../features/discussion/types'
import PaginationBar from '../shared/components/PaginationBar.vue'
import { useServerPagination } from '../shared/composables/useServerPagination'
import { getApiErrorMessage } from '../shared/api/http'

/** 个人主页讨论：服务端按作者筛选并分页。 */
const route = useRoute()
const userId = computed(() => route.params.id === 'mine' ? auth.user?.id ?? '' : String(route.params.id ?? ''))
const isSelf = computed(() => auth.user?.id === userId.value)

const errorMessage = useNotificationMessage('error')

const {
  items: items,
  isLoading,
  page,
  pageCount,
  total,
  go,
  load: loadPage,
} = useServerPagination<DiscussionListItem>({
  kind: 'discussions',
  fetchPage: (page, pageSize) =>
    discussionApi
      .list({ authorId: userId.value, page, pageSize })
      .then((result) => { errorMessage.value = ''; return result }).catch((cause) => {
        errorMessage.value = getApiErrorMessage(cause)
        throw cause
      }),
})
function load() {
  errorMessage.value = ''
  return loadPage(1)
}
watch(userId, () => void loadPage(1))

onMounted(load)
</script>

<template>
  <section class="page">
    <div class="page-heading">
      <h1 v-if="!isSelf">
        {{
          isSelf
            ? $t('profile.tabs.discussions')
            : $t('profile.tabs.other.discussions')
        }}
      </h1>
      <h1 v-else class="sr-only">{{ $t('profile.tabs.discussions') }}</h1>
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
        <span class="muted">{{
          $t('discussion.floorCount', { n: item.floorCount })
        }}</span>
      </RouterLink>
    </div>
    <PaginationBar
      :page="page"
      :pages="pageCount"
      :total="total"
      @update:page="go"
    />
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
