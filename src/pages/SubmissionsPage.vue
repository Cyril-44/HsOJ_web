<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { submissionApi } from '../features/submission/api'
import type { SubmissionView } from '../features/submission/types'
import SubmissionTable from '../features/submission/components/SubmissionTable.vue'
import PaginationBar from '../shared/components/PaginationBar.vue'
import { useServerPagination } from '../shared/composables/useServerPagination'
import { useDebouncedSearch } from '../shared/composables/useDebouncedSearch'

/** 提交目录：服务端执行范围、搜索和分页，临时提交仅本人和管理员可见。 */
type ScopeTab = 'public' | 'mine'
const scope = ref<ScopeTab>('public')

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
  fetchPage: (target, size) =>
    submissionApi.listPaged({
      ...(scope.value === 'public' ? { scope: 'public' } : {}),
      q: keyword.value.trim() || undefined,
      user: userQuery.value.trim() || undefined,
      page: target,
      pageSize: size,
    }),
})

async function loadSubmissions() {
  await load(page.value)
}

function switchScope(next: ScopeTab) {
  scope.value = next
  void load(1)
}

/** 搜索变化防抖回第 1 页；翻页直接拉取。 */
useDebouncedSearch([keyword, userQuery], 300, () => void load(1))

onMounted(async () => {
  await load(1)
})
</script>

<template>
  <section class="page">
    <div class="page-heading">
      <div>
        <p class="eyebrow">
          JUDGE
        </p>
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
        @click="loadSubmissions"
      >
        {{ $t('common.retry') }}
      </button>
    </div>

    <form
      class="filter-bar card"
      @submit.prevent="loadSubmissions"
    >
      <label>
        {{ $t('common.search') }}
        <input
          v-model="keyword"
          type="search"
          :placeholder="$t('submission.searchPlaceholder')"
        >
      </label>
      <label>
        {{ $t('submission.userSearch') }}
        <input
          v-model="userQuery"
          type="search"
          :placeholder="$t('submission.userSearchPlaceholder')"
        >
      </label>
      <button
        class="secondary"
        type="submit"
      >
        {{ $t('common.search') }}
      </button>
    </form>

    <!-- 范围：公开广场 / 我的 / 团队 -->
    <div class="card submission-scope-bar">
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
        @click="loadSubmissions"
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
.submission-scope-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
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
