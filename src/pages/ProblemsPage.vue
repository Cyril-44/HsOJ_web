<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { problemApi } from '../features/problem/api'
import type {
  ProblemRevision,
  ProblemSummary,
  ProblemVisibility,
} from '../features/problem/types'
import { useLocale } from '../shared/i18n/useLocale'
import { getApiErrorMessage } from '../shared/api/http'

const { locale } = useLocale()
const problems = ref<ProblemSummary[]>([])
const isLoading = ref(true)
const hasError = ref(false)
const errorMessage = ref('')
const keyword = ref('')
const visibility = ref<ProblemVisibility | 'all'>('all')

const filtered = computed(() => {
  const text = keyword.value.trim().toLowerCase()
  return problems.value.filter((problem) => {
    if (
      visibility.value !== 'all' &&
      problem.currentRevision.visibility !== visibility.value
    )
      return false
    if (!text) return true
    return (
      problem.slug.toLowerCase().includes(text) ||
      problem.bank.displayName.toLowerCase().includes(text) ||
      problem.currentRevision.locales.some((item) =>
        item.title.toLowerCase().includes(text),
      )
    )
  })
})

function localized(revision: ProblemRevision) {
  return (
    revision.locales.find((item) => item.locale === locale.value) ??
    revision.locales[0]
  )
}

async function loadProblems() {
  isLoading.value = true
  hasError.value = false
  errorMessage.value = ''
  try {
    problems.value = (await problemApi.list()).items
  } catch (error: unknown) {
    hasError.value = true
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    isLoading.value = false
  }
}

onMounted(loadProblems)
</script>

<template>
  <section class="page">
    <div class="page-heading">
      <div>
        <p class="eyebrow">
          {{ $t('problem.title') }}
        </p>
        <h1>{{ $t('problem.list') }}</h1>
      </div>
      <RouterLink
        class="primary"
        to="/problems/new"
      >
        {{
          $t('common.create')
        }}
      </RouterLink>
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
          placeholder="slug / 标题 / 题库"
        >
      </label>
      <label>
        可见性
        <select v-model="visibility">
          <option value="all">全部</option>
          <option value="public">public</option>
          <option value="unlisted">unlisted</option>
          <option value="private">private</option>
          <option value="archived">archived</option>
        </select>
      </label>
      <button
        class="secondary"
        type="button"
        @click="loadProblems"
      >
        {{ $t('common.retry') }}
      </button>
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
        @click="loadProblems"
      >
        {{ $t('common.retry') }}
      </button>
    </div>
    <div
      v-else-if="filtered.length === 0"
      class="card status-card"
    >
      {{ $t('problem.noProblems') }}
    </div>
    <div
      v-else
      class="problem-grid"
    >
      <RouterLink
        v-for="problem in filtered"
        :key="problem.id"
        class="problem-card"
        :to="`/problems/${problem.slug}`"
      >
        <div class="problem-card__top">
          <h2>
            {{ localized(problem.currentRevision)?.title ?? problem.slug }}
          </h2>
          <span
            class="difficulty"
            :data-state="problem.currentRevision.state"
          >{{ problem.currentRevision.state }}</span>
        </div>
        <p class="mono">
          {{ problem.slug }}
        </p>
        <p>
          {{
            localized(problem.currentRevision)?.statement?.slice(0, 160) ||
              $t('problem.noStatement')
          }}
        </p>
        <div class="problem-meta">
          <span>{{ problem.bank.displayName }}</span>
          <span>{{ problem.currentRevision.typeCode }}</span>
          <span>{{ problem.currentRevision.timeLimitMs }} ms</span>
          <span>{{
            Math.round(problem.currentRevision.memoryLimitKb / 1024)
          }}
            MiB</span>
          <span>{{ problem.currentRevision.visibility }}</span>
        </div>
        <span class="problem-card__link">{{ $t('common.view') }} →</span>
      </RouterLink>
    </div>
  </section>
</template>
