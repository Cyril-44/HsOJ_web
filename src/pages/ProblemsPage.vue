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
import { useDomain } from '../shared/domain/useDomain'

const { locale } = useLocale()
const { domainPath, profile, kind } = useDomain()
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
      tags(problem).some((tag) => tag.toLowerCase().includes(text)) ||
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

function tags(problem: ProblemSummary) {
  return problem.tags ?? []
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
          {{
            kind === 'global'
              ? $t('problem.title')
              : kind === 'personal'
                ? $t('domain.personal')
                : `${$t('domain.team')} · ${profile?.name ?? ''}`
          }}
        </p>
        <h1>{{ $t('problem.list') }}</h1>
      </div>
      <RouterLink
        class="primary"
        :to="domainPath('/problems/new')"
      >
        {{ $t('common.create') }}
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
          :placeholder="$t('problem.searchPlaceholder')"
        >
      </label>
      <label>
        {{ $t('problem.visibility') }}
        <select v-model="visibility">
          <option value="all">{{ $t('problem.all') }}</option>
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
      class="card problem-list-table"
    >
      <div class="problem-list-row problem-list-head">
        <span>{{ $t('problem.slug') }}</span>
        <span>{{ $t('problem.name') }}</span>
        <span>{{ $t('problem.tags') }}</span>
      </div>
      <RouterLink
        v-for="problem in filtered"
        :key="problem.id"
        class="problem-list-row"
        :to="domainPath(`/problems/${problem.slug}`)"
      >
        <span class="mono">{{ problem.slug }}</span>
        <span class="problem-name">
          <span
            v-if="problem.isGloballyExposed"
            :title="$t('problem.isGloballyExposed')"
          >🌐</span>
          <span
            v-else-if="problem.domainId && problem.domainId !== '0'"
            class="problem-domain-tag"
            :title="$t('problem.domainOwned')"
          >{{ $t('domain.badge') }}</span>
          {{ localized(problem.currentRevision)?.title ?? problem.slug }}
        </span>
        <span class="problem-tags">
          <span
            v-for="tag in tags(problem)"
            :key="tag"
            class="problem-tag"
          >
            {{ tag }}
          </span>
          <span
            v-if="tags(problem).length === 0"
            class="muted"
          >—</span>
        </span>
      </RouterLink>
    </div>
  </section>
</template>
