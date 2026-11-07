<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { submissionApi } from '../features/submission/api'
import type { SubmissionView } from '../features/submission/types'
import SubmissionTable from '../features/submission/components/SubmissionTable.vue'
import PaginationBar from '../shared/components/PaginationBar.vue'
import { useServerPagination } from '../shared/composables/useServerPagination'
import { useDebouncedSearch } from '../shared/composables/useDebouncedSearch'
import SearchPanel from '../shared/components/SearchPanel.vue'

/** 提交目录：服务端执行范围、搜索和分页，临时提交仅本人和管理员可见。 */
type ScopeTab = 'public' | 'mine'
const scope = ref<ScopeTab>('public')
const route = useRoute()
const router = useRouter()

const keyword = ref('')
const userQuery = ref('')

const SCOPE_TABS: Array<{ value: ScopeTab; labelKey: string }> = [
  { value: 'public', labelKey: 'submission.scope.public' },
  { value: 'mine', labelKey: 'submission.scope.mine' },
]

/**
 * 服务端分页 + 服务端搜索：q=题号/提交 ID 子串；user=提交人姓名子串或
 * UUID。仅在进入页面、搜索、翻页或手动操作时获取当前页。
 */
const {
  page,
  total,
  items: submissions,
  isLoading,
  hasError,
  pageCount,
  load,
  go,
} = useServerPagination<SubmissionView>({
  kind: 'submissions',
  urlSync: { route, router },
  fetchPage: (target, size) =>
    submissionApi.listPaged({
      ...(scope.value === 'public' ? { scope: 'public' } : {}),
      q: keyword.value.trim() || undefined,
      user: userQuery.value.trim() || undefined,
      page: target,
      pageSize: size,
    }),
})

const pendingSearch = useDebouncedSearch([keyword, userQuery], 300, () => void load(1))

function loadSubmissions() {
  pendingSearch.cancel()
  void load(1)
}

function retrySubmissions() {
  pendingSearch.cancel()
  void load(page.value)
}

function switchScope(next: ScopeTab) {
  pendingSearch.cancel()
  scope.value = next
  void load(1)
}

/** 搜索变化防抖回第 1 页；翻页直接拉取。 */

onMounted(async () => {
  await load()
})
</script>

<template>
  <section class="page">
    <div class="page-heading">
      <div>
        <h1>{{ $t('nav.submissions') }}</h1>
      </div>
      <RouterLink
        class="primary"
        to="/submissions/temporary/new"
      >
        {{ $t('temporarySubmission.title') }}
      </RouterLink>
      <button
        class="secondary"
        type="button"
        @click="retrySubmissions"
      >
        {{ $t('common.retry') }}
      </button>
    </div>

    <SearchPanel @submit="loadSubmissions">
      <template #above>
        <div class="submission-scope-options" role="group" :aria-label="$t('nav.submissions')">
          <button
            v-for="tab in SCOPE_TABS"
            :key="tab.value"
            :class="['submission-scope-tab', { active: scope === tab.value }]"
            type="button"
            @click="switchScope(tab.value)"
          >
            {{ $t(tab.labelKey) }}
          </button>
        </div>
      </template>
      <template #search>
        <input
          v-model="keyword"
          type="search"
          :aria-label="$t('common.search')"
          :placeholder="$t('submission.searchPlaceholder')"
        >
        <button class="primary" type="submit">
          {{ $t('common.search') }}
        </button>
      </template>
      <template #below>
        <label>
          <span>{{ $t('submission.userSearch') }}</span>
          <input
            v-model="userQuery"
            type="search"
            :aria-label="$t('submission.userSearch')"
            :placeholder="$t('submission.userSearchPlaceholder')"
          >
        </label>
      </template>
    </SearchPanel>

    <div
      v-if="isLoading"
      class="card status-card"
    >
      {{ $t('common.loading') }}
    </div>
    <div
      v-else-if="hasError"
      class="card status-card"
    >
      <button
        class="primary"
        type="button"
        @click="retrySubmissions"
      >
        {{ $t('common.retry') }}
      </button>
    </div>
    <div
      v-else-if="submissions.length === 0"
      class="card status-card"
    >
      {{ $t('common.empty') }}
    </div>
    <div
      v-else
      class="card data-table"
    >
      <SubmissionTable :items="submissions" />
      <PaginationBar
        :page="page"
        :pages="pageCount"
        :total="total"
        @update:page="go"
      />
    </div>
  </section>
</template>

<style scoped>
.submission-scope-options {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.submission-scope-tab {
  padding: 6px 16px;
  border-radius: 999px;
  border: 1px solid color-mix(in srgb, currentColor 25%, transparent);
  background: none;
  font: inherit;
  color: inherit;
  cursor: pointer;
}

.submission-scope-tab.active {
  background: color-mix(in srgb, #4c6ef5 12%, transparent);
  color: #4c6ef5;
  border-color: #4c6ef5;
  font-weight: 600;
}
</style>
