<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { NSelect } from 'naive-ui'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import { submissionApi } from '../features/submission/api'
import { adminSubmissionApi } from '../features/submission/admin-api'
import type { SubmissionView } from '../features/submission/types'
import SubmissionTable from '../features/submission/components/SubmissionTable.vue'
import PaginationBar from '../shared/components/PaginationBar.vue'
import { useServerPagination } from '../shared/composables/useServerPagination'
import SearchPanel from '../shared/components/SearchPanel.vue'
import DirectoryPanel from '../shared/components/DirectoryPanel.vue'
import { problemApi } from '../features/problem/api'
import type { LanguageCatalogEntry } from '../features/problem/types'
import { languageRefOf } from '../features/problem/problem-languages'
import { localDateRange } from '../shared/utils/date-range'

/** 提交目录：服务端执行范围、搜索和分页，临时提交仅本人和管理员可见。 */
type ScopeTab = 'public' | 'mine'
const scope = ref<ScopeTab>('public')
const route = useRoute()
const router = useRouter()
const { t } = useI18n()
const isAdminContext = computed(() => route.meta.adminContext === true)

const keyword = ref('')
const userQuery = ref('')
const statuses = ref<string[]>([])
const languages = ref<string[]>([])
const languageCatalog = ref<LanguageCatalogEntry[]>([])
const languageCatalogError = ref(false)
const dateFrom = ref('')
const dateThrough = ref('')
const invalidDateRange = ref(false)

const STATUS_FILTERS = [
  'accepted',
  'wrong_answer',
  'time_limit_exceeded',
  'memory_limit_exceeded',
  'output_limit_exceeded',
  'runtime_error',
  'compile_error',
  'system_error',
  'uke',
  'skipped',
  'pending',
  'queued',
  'running',
  'submitted',
]
const statusOptions = computed(() =>
  STATUS_FILTERS.map((value) => ({
    value,
    label: t(`submission.statusOptions.${value}`),
  })),
)
const languageOptions = computed(() => {
  const options = languageCatalog.value.map((entry) => ({
    value: languageRefOf(entry),
    label: entry.displayName,
  }))
  if (!options.some((option) => option.value === 'output_only')) {
    options.push({ value: 'output_only', label: t('outputAnswers.title') })
  }
  return options
})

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
    (isAdminContext.value ? adminSubmissionApi : submissionApi).listPaged({
      ...(!isAdminContext.value && scope.value === 'public' ? { scope: 'public' } : {}),
      q: keyword.value.trim() || undefined,
      user: userQuery.value.trim() || undefined,
      status: statuses.value.length ? [...statuses.value] : undefined,
      language: languages.value.length ? [...languages.value] : undefined,
      ...localDateRange(dateFrom.value, dateThrough.value),
      page: target,
      pageSize: size,
    }),
})

function canQuery() {
  invalidDateRange.value =
    Boolean(dateFrom.value && dateThrough.value) &&
    dateFrom.value > dateThrough.value
  return !invalidDateRange.value
}

function loadSubmissions() {
  if (!canQuery()) return
  void load(1)
}

function retrySubmissions() {
  if (!canQuery()) return
  void load(page.value)
}

function switchScope(next: ScopeTab) {
  if (!canQuery()) return
  scope.value = next
  void load(1)
}

function goToPage(target: number) {
  if (canQuery()) void go(target)
}

async function loadLanguageCatalog() {
  languageCatalogError.value = false
  try {
    languageCatalog.value = (await problemApi.languageCatalog()).items
  } catch {
    languageCatalogError.value = true
  }
}

onMounted(async () => {
  void loadLanguageCatalog()
  await load()
})
</script>

<template>
  <section class="page">
    <div v-if="!isAdminContext" class="page-heading">
      <div>
        <h1>{{ $t('nav.submissions') }}</h1>
      </div>
      <RouterLink
        class="primary"
        to="/submissions/temporary/new"
      >
        {{ $t('temporarySubmission.title') }}
      </RouterLink>
    </div>

    <DirectoryPanel>
      <template #filters>
        <SearchPanel embedded class="submission-filter-panel" @submit="loadSubmissions">
          <template v-if="!isAdminContext" #above>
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
            <div class="submission-search-fields">
              <input
                v-model="keyword"
                type="search"
                :aria-label="$t('submission.searchPlaceholder')"
                :placeholder="$t('submission.searchPlaceholder')"
              >
              <span class="submission-search-divider" aria-hidden="true" />
              <input
                v-model="userQuery"
                type="search"
                :aria-label="$t('submission.userSearch')"
                :placeholder="$t('submission.userSearchPlaceholder')"
              >
            </div>
            <button class="primary" type="submit">
              {{ $t('common.search') }}
            </button>
          </template>
          <template #below>
            <label class="submission-multi-filter">
              <span>{{ $t('submission.statusFilter') }}</span>
              <NSelect
                v-model:value="statuses"
                multiple
                clearable
                size="small"
                class="submission-status-select"
                :aria-label="$t('submission.statusFilter')"
                :options="statusOptions"
              />
            </label>
            <label class="submission-multi-filter">
              <span>{{ $t('submission.languageFilter') }}</span>
              <NSelect
                v-model:value="languages"
                multiple
                clearable
                size="small"
                class="submission-language-select"
                :aria-label="$t('submission.languageFilter')"
                :options="languageOptions"
              />
            </label>
            <button
              v-if="languageCatalogError"
              class="secondary"
              type="button"
              @click="loadLanguageCatalog"
            >
              {{ $t('submission.retryLanguages') }}
            </button>
            <label>
              <span>{{ $t('submission.dateFrom') }}</span>
              <input v-model="dateFrom" type="date">
            </label>
            <label>
              <span>{{ $t('submission.dateThrough') }}</span>
              <input v-model="dateThrough" type="date">
            </label>
            <p v-if="invalidDateRange" class="submission-filter-error" role="alert">
              {{ $t('submission.invalidDateRange') }}
            </p>
          </template>
        </SearchPanel>
      </template>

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
        @update:page="goToPage"
      />
    </div>
      </DirectoryPanel>
  </section>
</template>

<style scoped>
.submission-scope-options {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.submission-search-fields {
  display: flex;
  flex: 1;
  min-width: 0;
}
.submission-search-fields :deep(input) {
  width: 50%;
  min-width: 0;
  flex: 1 1 0;
  height: 36px;
  padding: 7px 12px;
  border-radius: 0;
  font: inherit;
  font-size: 0.875rem;
}
.submission-search-fields :deep(input:first-child) {
  border-radius: 4px 0 0 4px;
}
.submission-search-fields :deep(input:last-child) {
  border-radius: 0 4px 4px 0;
}
.submission-search-divider {
  width: 1px;
  flex: none;
  margin-block: 7px;
  background: var(--border);
}
.submission-filter-error {
  flex-basis: 100%;
  margin: 0;
  color: var(--danger);
  font-size: 0.8125rem;
}

.submission-multi-filter {
  flex: 1 1 220px;
  max-width: 360px;
}
.submission-multi-filter :deep(.n-base-selection) {
  min-width: 150px;
}

@media (max-width: 560px) {
  .submission-filter-panel :deep(.search-row) {
    flex-wrap: wrap;
  }
  .submission-filter-panel :deep(.search-row > button) {
    width: 100%;
    border-radius: 4px;
    margin-top: 6px;
  }
  .submission-search-fields {
    flex-basis: 100%;
  }
  .submission-search-fields :deep(input) {
    width: 50%;
    font-size: 0.75rem;
    padding-inline: 7px;
  }
  .submission-search-fields :deep(input:first-child) {
    border-radius: 4px 0 0 4px;
  }
  .submission-search-fields :deep(input:last-child) {
    border-radius: 0 4px 4px 0;
  }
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
