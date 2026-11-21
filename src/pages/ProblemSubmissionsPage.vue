<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import SubmissionSortControls, {
  type SortRule,
} from '../features/submission/components/SubmissionSortControls.vue'
import { useRoute, useRouter } from 'vue-router'
import { submissionApi } from '../features/submission/api'
import type { SubmissionView } from '../features/submission/types'
import { useWorkspace } from '../shared/domain/useWorkspace'
import SubmissionTable from '../features/submission/components/SubmissionTable.vue'
import PaginationBar from '../shared/components/PaginationBar.vue'
import { useServerPagination } from '../shared/composables/useServerPagination'
import { useDebouncedSearch } from '../shared/composables/useDebouncedSearch'
import SearchPanel from '../shared/components/SearchPanel.vue'

/**
 * 题目提交记录页（域感知）：某道题的公开提交记录 + 我的提交切换。
 * 团队域下额外提供「本团队」过滤（teamId）。
 */
const route = useRoute()
const router = useRouter()
const { workspacePath, teamId, isTeamWorkspace } = useWorkspace()

const slug = computed(() => String(route.params.slug ?? ''))

type ScopeTab = 'public' | 'mine' | 'team'
const scope = ref<ScopeTab>('public')

const userQuery = ref('')
const sortRules = ref<SortRule[]>([])
const sorting = computed(() =>
  sortRules.value.map((item) => `${item.field}:${item.direction}`).join(','),
)

const SCOPE_TABS: Array<{ value: ScopeTab; labelKey: string }> = [
  { value: 'public', labelKey: 'submission.scope.public' },
  { value: 'mine', labelKey: 'submission.scope.mine' },
]
if (isTeamWorkspace.value) {
  SCOPE_TABS.push({ value: 'team', labelKey: 'submission.scope.team' })
}

/** 服务端分页 + 提交人搜索；每次只请求一页。 */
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
      problemSlug: slug.value,
      sort: sorting.value || undefined,
      scope: scope.value === 'team' ? 'team' : scope.value,
      teamId: scope.value === 'team' ? teamId.value : undefined,
      user: userQuery.value.trim() || undefined,
      page: target,
      pageSize: size,
    }),
})

function switchScope(next: ScopeTab) {
  scope.value = next
  reloadSearch()
}

const pendingSearch = useDebouncedSearch(userQuery, 300, () => void load(1))

function reloadSearch() {
  pendingSearch.cancel()
  void load(1)
}

watch([sorting, slug], reloadSearch)
onMounted(() => load())
</script>

<template>
  <section class="page">
    <RouterLink
      class="back-link"
      :to="workspacePath(`/problems/${slug}`)"
    >
      ← {{ $t('problem.detail') }}
    </RouterLink>
    <div class="page-heading">
      <div>
        <h1>{{ $t('problem.submissions') }}</h1>
        <p class="muted mono">{{ slug }}</p>
      </div>
      <RouterLink
        class="primary"
        to="/submissions/temporary/new"
      >
        {{ $t('temporarySubmission.title') }}
      </RouterLink>
    </div>

    <SearchPanel @submit="reloadSearch">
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
          v-model="userQuery"
          type="search"
          :aria-label="$t('submission.userSearch')"
          :placeholder="$t('submission.userSearchPlaceholder')"
        >
        <button class="primary" type="submit">
          {{ $t('common.search') }}
        </button>
      </template>
      <template #below>
        <SubmissionSortControls v-model="sortRules" />
      </template>
    </SearchPanel>
    <div
      v-if="hasError"
      class="card status-card"
    >
      <button
        class="primary"
        type="button"
        @click="load(page)"
      >
        {{ $t('common.retry') }}
      </button>
    </div>

    <div
      v-if="isLoading"
      class="card status-card"
    >
      {{ $t('common.loading') }}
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
