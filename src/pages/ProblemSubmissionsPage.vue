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
import { parsePageQuery, useServerPagination } from '../shared/composables/useServerPagination'
import { useDebouncedSearch } from '../shared/composables/useDebouncedSearch'
import SearchPanel from '../shared/components/SearchPanel.vue'
import { useAuthStore } from '../features/auth/stores/auth'

/**
 * 题目提交记录页（域感知）：某道题的公开提交记录 + 我的提交切换。
 * 团队域下额外提供「本团队」过滤（teamId）。
 */
const route = useRoute()
const router = useRouter()
const { workspacePath, teamId, isTeamWorkspace } = useWorkspace()
const auth = useAuthStore()

const slug = computed(() => String(route.params.slug ?? ''))

type ScopeTab = 'public' | 'mine' | 'team' | 'all'
const canSeeAll = computed(() => auth.user?.role === 'admin' && auth.user.isActive !== false)
const validScope = (value: unknown): ScopeTab => {
  const raw = Array.isArray(value) ? value[0] : value
  if (raw === 'mine' || (raw === 'team' && isTeamWorkspace.value) || (raw === 'all' && canSeeAll.value)) return raw
  return 'public'
}
const scope = ref<ScopeTab>(validScope(route.query.scope))

const userQuery = ref('')
const sortRules = ref<SortRule[]>([])
const sorting = computed(() =>
  sortRules.value.map((item) => `${item.field}:${item.direction}`).join(','),
)

const SCOPE_TABS = computed<Array<{ value: ScopeTab; labelKey: string }>>(() => [
  { value: 'public', labelKey: 'submission.scope.public' },
  { value: 'mine', labelKey: 'submission.scope.mine' },
  ...(isTeamWorkspace.value ? [{ value: 'team' as const, labelKey: 'submission.scope.team' }] : []),
  ...(canSeeAll.value ? [{ value: 'all' as const, labelKey: 'submission.scope.all' }] : []),
])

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
  urlSync: { route, router, watchPageQuery: false },
  fetchPage: (target, size) =>
    submissionApi.listPaged({
      problemSlug: slug.value,
      sort: sorting.value || undefined,
      scope: scope.value,
      teamId: scope.value === 'team' ? teamId.value : undefined,
      user: userQuery.value.trim() || undefined,
      page: target,
      pageSize: size,
    }),
})

function scopeLocation(next: ScopeTab, mode: 'push' | 'replace' = 'push', resetPage = true) {
  const query = { ...route.query, scope: next, ...(resetPage ? { page: '1' } : {}) }
  void (mode === 'push'
    ? router.push({ path: route.path, query, hash: route.hash })
    : router.replace({ path: route.path, query, hash: route.hash }))
}

function switchScope(next: ScopeTab) {
  if (next === scope.value) return
  pendingSearch.cancel()
  scopeLocation(next)
}

const pendingSearch = useDebouncedSearch(userQuery, 300, () => void load(1))

function reloadSearch() {
  pendingSearch.cancel()
  void load(1)
}

watch([sorting, slug], reloadSearch)
watch(() => [route.query.scope, route.query.page] as const, ([requestedScope]) => {
  const next = validScope(requestedScope)
  const targetPage = parsePageQuery(route.query.page)
  const scopeChanged = scope.value !== next
  const pageChanged = page.value !== targetPage
  if (scopeChanged) {
    pendingSearch.cancel()
    scope.value = next
  }
  if (requestedScope !== next) {
    const query = { ...route.query, scope: next, page: String(targetPage) }
    void router.replace({ path: route.path, query, hash: route.hash })
    if (scopeChanged || pageChanged) void load(targetPage, 'replace', false)
    return
  }
  if (scopeChanged || pageChanged) void load(targetPage)
}, { flush: 'sync' })
onMounted(() => {
  const normalized = validScope(route.query.scope)
  const targetPage = parsePageQuery(route.query.page)
  scope.value = normalized
  const rawPage = Array.isArray(route.query.page) ? route.query.page[0] : route.query.page
  if (route.query.scope !== normalized || rawPage !== String(targetPage)) {
    const query = { ...route.query, scope: normalized, page: String(targetPage) }
    void router.replace({ path: route.path, query, hash: route.hash })
  }
  void load(targetPage, 'replace', false)
})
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

    <template v-if="isLoading && submissions.length === 0" />
    <div
      v-else-if="!isLoading && submissions.length === 0"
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
