<script setup lang="ts">
import { selectContent } from '../features/problem/statement'
import { useNotificationMessage } from '../shared/notifications/notifications'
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
import {
  acceptancePercent,
  difficultyLabelKey,
} from '../features/problem/problem-meta'
import { PAGE_SIZES } from '../shared/pagination'
import { usePagination } from '../shared/composables/usePagination'
import PaginationBar from '../shared/components/PaginationBar.vue'

const { locale } = useLocale()
const { domainPath, profile, kind, domainId } = useDomain()
const problems = ref<ProblemSummary[]>([])
const isLoading = ref(true)
const hasError = ref(false)
const errorMessage = useNotificationMessage('error')
const keyword = ref('')
const visibility = ref<ProblemVisibility | 'all'>('all')

/** 归属域规范化：`0`、零 UUID 与缺省都视为根域。 */
const ZERO_UUID = '00000000-0000-0000-0000-000000000000'
function isRootDomain(id: string | undefined | null): boolean {
  return !id || id === '0' || id === ZERO_UUID
}

/**
 * 客户端兜底过滤：后端 domainId 参数（designed）未上线时，
 * 按返回值里的 domainId/isGloballyExposed 过滤出当前作用域的题目。
 * 根域视图 = 根域题目 + 其他域经 expose 映像的题目。
 */
function belongsToScope(problem: ProblemSummary): boolean {
  if (kind.value === 'global') {
    return isRootDomain(problem.domainId) || problem.isGloballyExposed === true
  }
  const wanted =
    domainId.value === '0' ? ZERO_UUID : domainId.value
  return problem.domainId === wanted
}

const filtered = computed(() => {
  const text = keyword.value.trim().toLowerCase()
  return problems.value.filter((problem) => {
    if (!belongsToScope(problem)) return false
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

const { page, pageCount, paged } = usePagination(
  filtered,
  PAGE_SIZES.problems,
)

function localized(revision: ProblemRevision) {
  return (
    selectContent(revision.locales, locale.value)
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
    // 服务端过滤（designed）+ 客户端兜底过滤双保险。
    problems.value = (
      await problemApi.list(
        kind.value === 'global' ? { domainId: '0' } : { domainId: domainId.value },
      )
    ).items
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
    <template v-else>
      <div class="card problem-list-table">
        <div class="problem-list-row problem-list-head">
          <span class="problem-status-col">{{ $t('problem.state') }}</span>
          <span>{{ $t('problem.slug') }}</span>
          <span>{{ $t('problem.name') }}</span>
          <span>{{ $t('problem.tags') }}</span>
          <span class="problem-stat-col">{{ $t('problem.difficulty') }}</span>
          <span class="problem-stat-col">{{ $t('problem.stats.submissions') }}</span>
          <span class="problem-stat-col">{{ $t('problem.stats.acceptanceRate') }}</span>
        </div>
        <RouterLink
          v-for="problem in paged"
          :key="problem.id"
          class="problem-list-row"
          :to="domainPath(`/problems/${problem.slug}`)"
        >
          <span
            class="problem-status-col problem-status"
            :class="problem.myStatus ? `problem-status--${problem.myStatus}` : ''"
            :title="problem.myStatus ? $t(`problem.myStatus.${problem.myStatus}`) : undefined"
          >
            <template v-if="problem.myStatus === 'solved'">✓</template>
            <template v-else-if="problem.myStatus === 'attempted'">✗</template>
          </span>
          <span class="mono">{{ problem.slug }}</span>
          <span class="problem-name">
            <span
              v-if="problem.isGloballyExposed"
              :title="$t('problem.isGloballyExposed')"
            >🌐</span>
            {{ localized(problem.currentRevision)?.title ?? problem.slug }}
          </span>
          <span class="problem-tags">
            <span
              v-for="tag in tags(problem)"
              :key="tag"
              class="problem-tag problem-tag--filter"
              role="button"
              tabindex="0"
              :title="$t('problem.filterByTag')"
              @click.stop.prevent="keyword = tag"
              @keydown.enter.prevent="keyword = tag"
            >
              {{ tag }}
            </span>
            <span
              v-if="tags(problem).length === 0"
              class="muted"
            >—</span>
          </span>
          <span class="problem-stat-col">
            {{ problem.difficulty ? $t(difficultyLabelKey(problem.difficulty)) : '—' }}
          </span>
          <span class="problem-stat-col">
            {{ problem.stats?.submissionCount ?? '—' }}
          </span>
          <span class="problem-stat-col">{{ acceptancePercent(problem.stats) }}</span>
        </RouterLink>
      </div>
      <PaginationBar
        v-model:page="page"
        :pages="pageCount"
        :total="filtered.length"
      />
    </template>
  </section>
</template>
