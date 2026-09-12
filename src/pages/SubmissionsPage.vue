<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { submissionApi } from '../features/submission/api'
import type {
  SubmissionStatus,
  SubmissionView,
} from '../features/submission/types'
import { getApiErrorMessage } from '../shared/api/http'
import VerdictBadge from '../shared/components/VerdictBadge.vue'

const submissions = ref<SubmissionView[]>([])
const isLoading = ref(true)
const hasError = ref(false)
const errorMessage = ref('')
const keyword = ref('')
const status = ref<SubmissionStatus | 'all'>('all')
const updatedAt = ref('')
let timer = 0

const filtered = computed(() => {
  const text = keyword.value.trim().toLowerCase()
  return submissions.value.filter((item) => {
    if (status.value !== 'all' && item.currentRevision.status !== status.value)
      return false
    if (!text) return true
    return (
      item.problemSlug.toLowerCase().includes(text) ||
      item.id.toLowerCase().includes(text)
    )
  })
})

async function loadSubmissions() {
  try {
    const result = await submissionApi.list()
    submissions.value = result.items
    updatedAt.value = new Date().toLocaleTimeString()
    hasError.value = false
  } catch (error: unknown) {
    hasError.value = true
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    isLoading.value = false
  }
}

onMounted(() => {
  void loadSubmissions()
  timer = window.setInterval(() => void loadSubmissions(), 5000)
})
onUnmounted(() => window.clearInterval(timer))
</script>

<template>
  <section class="page">
    <div class="page-heading">
      <div>
        <p class="eyebrow">
          Judge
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

    <form
      class="filter-bar card"
      @submit.prevent
    >
      <label>
        {{ $t('common.search') }}
        <input
          v-model="keyword"
          type="search"
          placeholder="题目 slug / 提交 ID"
        >
      </label>
      <label>
        状态
        <select v-model="status">
          <option value="all">全部</option>
          <option value="queued">queued</option>
          <option value="running">running</option>
          <option value="done">done</option>
          <option value="failed">failed</option>
        </select>
      </label>
      <p class="muted">
        自动刷新：{{ updatedAt || '—' }}
      </p>
    </form>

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
.submission-score {
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
</style>
