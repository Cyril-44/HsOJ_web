<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import SubmissionSortControls, {
  type SortRule,
} from '../features/submission/components/SubmissionSortControls.vue'
import { useRoute } from 'vue-router'
import { submissionApi } from '../features/submission/api'
import type { SubmissionView } from '../features/submission/types'
import { useDomain } from '../shared/domain/useDomain'
import { formatScore } from '../shared/format/score'
import VerdictBadge from '../shared/components/VerdictBadge.vue'
import PaginationBar from '../shared/components/PaginationBar.vue'
import { useServerPagination } from '../shared/composables/useServerPagination'
import { useDebouncedSearch } from '../shared/composables/useDebouncedSearch'
import { useUserNames } from '../shared/user-names/useUserNames'

/**
 * 题目提交记录页（域感知）：某道题的公开提交记录 + 我的提交切换。
 * 团队域下额外提供「本团队」过滤（teamId）。
 */
const route = useRoute()
const { domainPath, domainId, kind } = useDomain()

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
if (kind.value === 'team') {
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
  fetchPage: (target, size) =>
    submissionApi.listPaged({
      problemSlug: slug.value,
      sort: sorting.value || undefined,
      scope: scope.value === 'team' ? 'team' : scope.value,
      teamId: scope.value === 'team' ? domainId.value : undefined,
      user: userQuery.value.trim() || undefined,
      page: target,
      pageSize: size,
    }),
})

/** 提交人列：UUID → 显示名。 */
const { resolve: resolveUserName } = useUserNames()

function switchScope(next: ScopeTab) {
  scope.value = next
  void load(1)
}

useDebouncedSearch(userQuery, 300, () => void load(1))

watch([sorting, slug], () => void load(1))
onMounted(() => load(1))
</script>

<template>
  <section class="page">
    <RouterLink
      class="back-link"
      :to="domainPath(`/problems/${slug}`)"
    >
      ← {{ $t('problem.detail') }}
    </RouterLink>
    <div class="page-heading">
      <div>
        <p class="eyebrow mono">
          {{ slug }}
        </p>
        <h1>{{ $t('problem.submissions') }}</h1>
      </div>
      <RouterLink
        class="primary"
        to="/submissions/temporary/new"
      >
        {{
          $t('temporarySubmission.title')
        }}
      </RouterLink>
    </div>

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
      <label class="submission-user-search">
        {{ $t('submission.userSearch') }}
        <input
          v-model="userQuery"
          type="search"
          :placeholder="$t('submission.userSearchPlaceholder')"
        >
      </label>
    </div>

    <SubmissionSortControls v-model="sortRules" />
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
      <div class="data-row data-head problem-sub-grid">
        <span>{{ $t('adminUsers.user') }}</span>
        <span>{{ $t('problemSubmit.language') }}</span>
        <span>{{ $t('problem.state') }}</span>
        <span>{{ $t('submission.totalScore') }}</span>
        <span>{{ $t('submission.totalTime') }}</span>
        <span>{{ $t('submission.maxTime') }}</span>
        <span>{{ $t('submission.peakMemory') }}</span>
        <span />
      </div>
      <RouterLink
        v-for="item in submissions"
        :key="item.id"
        class="data-row problem-sub-grid"
        :to="`/submissions/${item.id}`"
      >
        <span>{{
          resolveUserName(item.userId) ?? item.userId.slice(0, 8)
        }}</span>
        <span>{{ item.language }}</span>
        <span>
          <VerdictBadge
            v-if="item.resultVisibility !== 'compile_only'"
            size="sm"
            :verdict-code="item.currentRevision.verdictCode"
            :verdict="item.currentRevision.verdict"
            :status="item.currentRevision.status"
          />
          <span
            v-else
            class="muted"
          >{{
            $t(`contest.compilation.${item.currentRevision.compilationStatus || 'pending'}`)
          }}</span>
        </span>
        <span>{{
          item.resultVisibility === 'compile_only'
            ? '—'
            : `${formatScore(item.currentRevision.score)} pts`
        }}</span>
        <span>{{
          item.resultVisibility === 'compile_only'
            ? '—'
            : `${item.currentRevision.totalTimeMs} ms`
        }}</span>
        <span>{{
          item.resultVisibility === 'compile_only'
            ? '—'
            : `${item.currentRevision.maxTimeMs ?? 0} ms`
        }}</span>
        <span>{{
          item.resultVisibility === 'compile_only'
            ? '—'
            : `${Math.round(item.currentRevision.peakMemoryKb / 1024)} MiB`
        }}</span>
        <span>{{ $t('common.view') }}</span>
      </RouterLink>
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
.problem-sub-grid {
  grid-template-columns: 0.9fr 0.7fr 1.3fr 0.9fr 0.8fr 0.8fr 0.9fr auto;
}

.submission-scope-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  flex-wrap: wrap;
}

.submission-user-search {
  margin-left: auto;
  font-size: 13px;
  display: inline-flex;
  align-items: center;
  gap: 8px;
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
