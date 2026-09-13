<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { submissionApi } from '../features/submission/api'
import type { SubmissionView } from '../features/submission/types'
import { getApiErrorMessage } from '../shared/api/http'
import VerdictBadge from '../shared/components/VerdictBadge.vue'

/**
 * 提交记录页：
 * - 公开广场（默认）：仅公开可见的提交——全域题目 + 「公开榜且公开成绩」
 *   的比赛提交（scope=public，designed 契约；后端未上线前降级为我的记录）；
 * - 我的：个人提交历史（scope=mine）。
 * 团队维度的提交记录在团队页的「提交记录」选项卡（scope=team&teamId）。
 * 5s 自动刷新，评测中的记录在详情页内由 SSE/轮询实时更新。
 */
type ScopeTab = 'public' | 'mine'
const scope = ref<ScopeTab>('public')

const submissions = ref<SubmissionView[]>([])
const isLoading = ref(true)
const hasError = ref(false)
const errorMessage = ref('')
const keyword = ref('')
const status = ref<string>('all')
const updatedAt = ref('')
let refreshTimer = 0

const SCOPE_TABS: Array<{ value: ScopeTab; labelKey: string }> = [
  { value: 'public', labelKey: 'submission.scope.public' },
  { value: 'mine', labelKey: 'submission.scope.mine' },
]

const statusOptions = ['all', 'queued', 'running', 'done', 'failed'] as const

const filtered = computed(() => {
  return submissions.value.filter((item) => {
    if (status.value !== 'all' && item.currentRevision.status !== status.value)
      return false
    const text = keyword.value.trim().toLowerCase()
    if (!text) return true
    return (
      item.problemSlug.toLowerCase().includes(text) ||
      item.id.toLowerCase().includes(text)
    )
  })
})

function listQuery(): Parameters<typeof submissionApi.list>[0] {
  const query: Parameters<typeof submissionApi.list>[0] = {}
  if (scope.value === 'public') query.scope = 'public'
  return query
}

async function loadSubmissions() {
  isLoading.value = true
  hasError.value = false
  errorMessage.value = ''
  try {
    // scope=public / teamId 为 designed 参数：后端未实现时忽略未知参数并
    // 返回我的历史——页面仍可用，语义降级为「我的」。
    const result = await submissionApi.list(listQuery())
    submissions.value = result.items
    updatedAt.value = new Date().toLocaleTimeString()
  } catch (error: unknown) {
    hasError.value = true
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    isLoading.value = false
  }
}


function switchScope(next: ScopeTab) {
  scope.value = next
  void loadSubmissions()
}

onMounted(async () => {
  await loadSubmissions()
  refreshTimer = window.setInterval(() => {
    void loadSubmissions()
  }, 5000)
})
onUnmounted(() => window.clearInterval(refreshTimer))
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
      <button
        class="secondary"
        type="button"
        @click="loadSubmissions"
      >
        {{ $t('common.retry') }}
      </button>
    </div>

    <p
      v-if="errorMessage"
      class="error-message card"
    >
      {{ errorMessage }}
    </p>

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
        {{ $t('problem.state') }}
        <select v-model="status">
          <option
            v-for="option in statusOptions"
            :key="option"
            :value="option"
          >
            {{ option === 'all' ? $t('problem.all') : option }}
          </option>
        </select>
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
      <span class="muted submission-updated-at">
        {{ $t('submission.autoRefresh') }}: {{ updatedAt || '—' }}
      </span>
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
      <p class="error-message">
        {{ errorMessage }}
      </p>
      <button
        class="primary"
        type="button"
        @click="loadSubmissions"
      >
        {{ $t('common.retry') }}
      </button>
    </div>
    <div
      v-else-if="filtered.length === 0"
      class="card status-card"
    >
      {{ $t('common.empty') }}
    </div>
    <div
      v-else
      class="card data-table"
    >
      <div class="data-row data-head submission-grid">
        <span>{{ $t('problem.slug') }}</span>
        <span>{{ $t('problemSubmit.language') }}</span>
        <span>{{ $t('problem.state') }}</span>
        <span>{{ $t('submission.totalScore') }}</span>
        <span>{{ $t('submission.totalTime') }}</span>
        <span>{{ $t('submission.totalMemory') }}</span>
        <span />
      </div>
      <RouterLink
        v-for="submission in filtered"
        :key="submission.id"
        class="data-row submission-grid"
        :to="`/submissions/${submission.id}`"
      >
        <span class="mono">{{ submission.problemSlug }}</span>
        <span>{{ submission.language }}</span>
        <span>
          <VerdictBadge
            size="sm"
            :verdict-code="submission.currentRevision.verdictCode"
            :verdict="submission.currentRevision.verdict"
            :status="submission.currentRevision.status"
          />
        </span>
        <span class="submission-score">
          {{ submission.currentRevision.score }}<template v-if="submission.currentRevision.maxScore !== undefined"> / {{ submission.currentRevision.maxScore }}</template> pts
        </span>
        <span>{{ submission.currentRevision.totalTimeMs }} ms</span>
        <span>{{
          Math.round(submission.currentRevision.peakMemoryKb / 1024)
        }}
          MiB</span>
        <span>{{ $t('common.view') }}</span>
      </RouterLink>
    </div>
  </section>
</template>

<style scoped>
.submission-grid {
  grid-template-columns: 1.2fr 0.7fr 1.3fr 1fr 0.8fr 0.9fr auto;
}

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

.submission-team-select {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
}

.submission-updated-at {
  margin-left: auto;
  font-size: 12px;
}

.submission-score {
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
</style>
