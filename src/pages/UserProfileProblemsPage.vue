<script setup lang="ts">
import { selectContent } from '../features/problem/statement'
import { useNotificationMessage } from '../shared/notifications/notifications'
import { computed, onMounted, watch } from 'vue'
import { useRoute } from 'vue-router'
import { problemApi } from '../features/problem/api'
import type { ProblemRevision, ProblemSummary } from '../features/problem/types'
import { useAuthStore } from '../features/auth/stores/auth'
import PaginationBar from '../shared/components/PaginationBar.vue'
import { useServerPagination } from '../shared/composables/useServerPagination'
import { getApiErrorMessage } from '../shared/api/http'

/** 个人主页题目：服务端按作者、权限筛选并分页。 */
const route = useRoute()
const auth = useAuthStore()

const userId = computed(() => route.params.id === 'mine' ? auth.user?.id ?? '' : String(route.params.id ?? ''))
const isSelf = computed(() => auth.user?.id === userId.value)

const errorMessage = useNotificationMessage('error')

const {
  items: problems,
  isLoading,
  page,
  pageCount,
  total,
  go,
  load: loadPage,
} = useServerPagination<ProblemSummary>({
  kind: 'problems',
  fetchPage: (page, pageSize) =>
    problemApi
      .list({ ownerId: userId.value, scope: 'all', page, pageSize })
      .then((result) => {
        errorMessage.value = ''
        return result
      })
      .catch((cause) => {
        errorMessage.value = getApiErrorMessage(cause)
        throw cause
      }),
})
function load() {
  errorMessage.value = ''
  return loadPage(1)
}
watch(userId, () => void loadPage(1))

function localized(revision: ProblemRevision) {
  return selectContent(revision.branches, '')
}

onMounted(load)
</script>

<template>
  <section class="page">
    <div class="page-heading">
      <h1 v-if="!isSelf">
        {{
          isSelf
            ? $t('profile.tabs.problems')
            : $t('profile.tabs.other.problems')
        }}
      </h1>
      <h1 v-else class="sr-only">{{ $t('profile.tabs.problems') }}</h1>
      <RouterLink
        v-if="isSelf"
        class="primary"
        :to="`/problems/new?domain=${userId}`"
      >
        + {{ $t('personalProblem.new') }}
      </RouterLink>
    </div>

    <div v-if="isLoading" class="card status-card">
      {{ $t('common.loading') }}
    </div>
    <div v-else-if="problems.length === 0" class="card status-card">
      {{ $t('common.empty') }}
    </div>
    <div v-else class="card">
      <RouterLink
        v-for="problem in problems"
        :key="problem.id"
        class="creation-row"
        :to="`/problems/${problem.slug}`"
      >
        <span class="mono">{{ problem.slug }}</span>
        <span>{{
          localized(problem.currentRevision)?.title ?? problem.slug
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
