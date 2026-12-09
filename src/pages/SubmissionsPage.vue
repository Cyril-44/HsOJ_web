<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { NSelect } from 'naive-ui'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import { submissionApi } from '../features/submission/api'
import { adminSubmissionApi } from '../features/submission/admin-api'
import type { SubmissionView } from '../features/submission/types'
import SubmissionTable from '../features/submission/components/SubmissionTable.vue'
import PaginationBar from '../shared/components/PaginationBar.vue'
import {
  parsePageQuery,
  useServerPagination,
} from '../shared/composables/useServerPagination'
import SearchPanel from '../shared/components/SearchPanel.vue'
import DirectoryPanel from '../shared/components/DirectoryPanel.vue'
import { problemApi } from '../features/problem/api'
import type { LanguageCatalogEntry } from '../features/problem/types'
import { LANGUAGE_CATALOG } from '../features/problem/problem-languages'
import { localDateRange } from '../shared/utils/date-range'
import {
  createStatusTagRenderer,
  languageFilterOptions,
  statusFilterOptions,
} from '../features/submission/filters'
import type { AdminBatch } from '../features/submission/admin-api'
import { useAuthStore } from '../features/auth/stores/auth'
import {
  ADMIN_CAPABILITIES,
  hasAdminCapability,
} from '../features/admin/capabilities'

/** 提交目录：服务端执行范围、搜索和分页，临时提交仅本人和管理员可见。 */
type ScopeTab = 'public' | 'mine'
const scope = ref<ScopeTab>('public')
const route = useRoute()
const router = useRouter()
const { t } = useI18n()
const auth = useAuthStore()
const canViewAdminSubmissions = computed(() =>
  hasAdminCapability(auth.user, ADMIN_CAPABILITIES.submissions),
)
const isAdminContext = computed(() => route.meta.adminContext === true)
const isBatchMode = computed(
  () =>
    isAdminContext.value &&
    route.query.kind === 'batch' &&
    canViewAdminSubmissions.value,
)

const keyword = ref('')
const userQuery = ref('')
const statuses = ref<string[]>([])
const batchStatus = ref<
  'preparing' | 'queued' | 'running' | 'done' | 'failed' | 'terminated' | ''
>('')
const languages = ref<string[]>([])
const languageCatalog = ref<LanguageCatalogEntry[]>(LANGUAGE_CATALOG)
const languageCatalogError = ref(false)
const dateFrom = ref('')
const dateThrough = ref('')
const invalidDateRange = ref(false)

const statusOptions = computed(() => statusFilterOptions(t))
const renderStatusTag = createStatusTagRenderer(t)
const languageOptions = computed(() =>
  languageFilterOptions(languageCatalog.value, t),
)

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
  urlSync: { route, router, watchPageQuery: false },
  fetchPage: (target, size) =>
    (isAdminContext.value ? adminSubmissionApi : submissionApi).listPaged({
      ...(!isAdminContext.value && scope.value === 'public'
        ? { scope: 'public' }
        : {}),
      q: keyword.value.trim() || undefined,
      user: userQuery.value.trim() || undefined,
      status: statuses.value.length ? [...statuses.value] : undefined,
      language: languages.value.length ? [...languages.value] : undefined,
      ...localDateRange(dateFrom.value, dateThrough.value),
      page: target,
      pageSize: size,
    }),
})
const {
  page: batchPage,
  total: batchTotal,
  items: batches,
  isLoading: batchLoading,
  hasError: batchError,
  pageCount: batchPages,
  load: loadBatches,
  go: goBatchPage,
} = useServerPagination<AdminBatch>({
  kind: 'submissions',
  urlSync: { route, router, watchPageQuery: false },
  fetchPage: (target, size) =>
    adminSubmissionApi.listBatches({
      q: keyword.value.trim() || undefined,
      user: userQuery.value.trim() || undefined,
      status: batchStatus.value || undefined,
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

function batchStatusKey(status: string) {
  return status === 'preparing' || status === 'failed' || status === 'terminated'
    ? `contest.batch.status.${status}`
    : status === 'queued'
    ? 'contest.batch.status.queued'
    : status === 'running'
      ? 'contest.batch.status.running'
      : 'contest.batch.status.done'
}

function loadSubmissions() {
  if (!canQuery()) return
  if (isBatchMode.value) void loadBatches(1)
  else void load(1)
}

function retrySubmissions() {
  if (!canQuery()) return
  if (isBatchMode.value) void loadBatches(batchPage.value)
  else void load(page.value)
}

function switchKind(kind: 'submission' | 'batch') {
  const query = { ...route.query, page: '1' } as Record<string, unknown>
  if (kind === 'batch') query.kind = 'batch'
  else delete query.kind
  void router.push({
    path: route.path,
    query: query as never,
    hash: route.hash,
  })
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
    const response = await problemApi.languageCatalog()
    if (Array.isArray(response?.items) && response.items.length > 0) {
      languageCatalog.value = response.items
    }
  } catch {
    languageCatalogError.value = true
  }
}

onMounted(async () => {
  void loadLanguageCatalog()
  await (isBatchMode.value ? loadBatches() : load())
})
watch([isBatchMode, () => route.query.page], ([batch, value], [wasBatch]) => {
  const target = parsePageQuery(value)
  const selectedPage = batch ? batchPage.value : page.value
  if (batch === wasBatch && target === selectedPage) return
  if (batch) void loadBatches(target)
  else void load(target)
})
</script>

<template>
  <section class="page">
    <div v-if="!isAdminContext" class="page-heading">
      <div>
        <h1>{{ $t('nav.submissions') }}</h1>
      </div>
      <RouterLink class="primary" to="/submissions/temporary/new">
        {{ $t('temporarySubmission.title') }}
      </RouterLink>
    </div>

    <DirectoryPanel>
      <template #filters>
        <SearchPanel
          embedded
          class="submission-filter-panel"
          @submit="loadSubmissions"
        >
          <template v-if="!isAdminContext" #above>
            <div
              class="submission-scope-options"
              role="group"
              :aria-label="$t('nav.submissions')"
            >
              <button
                v-for="tab in SCOPE_TABS"
                :key="tab.value"
                :class="[
                  'submission-scope-tab',
                  { active: scope === tab.value },
                ]"
                type="button"
                @click="switchScope(tab.value)"
              >
                {{ $t(tab.labelKey) }}
              </button>
            </div>
          </template>
          <template v-else-if="canViewAdminSubmissions" #above>
            <div
              class="admin-submission-kinds"
              role="group"
              :aria-label="$t('adminBatch.kind')"
            >
              <button
                class="submission-scope-tab"
                :class="{ active: !isBatchMode }"
                type="button"
                @click="switchKind('submission')"
              >
                {{ $t('adminBatch.submissions') }}
              </button>
              <button
                class="submission-scope-tab"
                :class="{ active: isBatchMode }"
                type="button"
                @click="switchKind('batch')"
              >
                {{ $t('adminBatch.batches') }}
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
              />
              <span class="submission-search-divider" aria-hidden="true" />
              <input
                v-model="userQuery"
                type="search"
                :aria-label="$t('submission.userSearch')"
                :placeholder="$t('submission.userSearchPlaceholder')"
              />
            </div>
            <button class="primary" type="submit">
              {{ $t('common.search') }}
            </button>
          </template>
          <template #below>
            <label v-if="!isBatchMode" class="submission-multi-filter">
              <span>{{ $t('submission.statusFilter') }}</span>
              <NSelect
                v-model:value="statuses"
                multiple
                clearable
                size="small"
                class="submission-status-select"
                :aria-label="$t('submission.statusFilter')"
                :options="statusOptions"
                :render-tag="renderStatusTag"
              />
            </label>
            <label v-else class="submission-multi-filter">
              <span>{{ $t('submission.statusFilter') }}</span>
              <select v-model="batchStatus">
                <option value="">{{ $t('adminBatch.allStatuses') }}</option>
                <option value="preparing">
                  {{ $t('contest.batch.status.preparing') }}
                </option>
                <option value="queued">
                  {{ $t('contest.batch.status.queued') }}
                </option>
                <option value="running">
                  {{ $t('contest.batch.status.running') }}
                </option>
                <option value="done">
                  {{ $t('contest.batch.status.done') }}
                </option>
                <option value="failed">
                  {{ $t('contest.batch.status.failed') }}
                </option>
                <option value="terminated">
                  {{ $t('contest.batch.status.terminated') }}
                </option>
              </select>
            </label>
            <label v-if="!isBatchMode" class="submission-multi-filter">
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
              v-if="!isBatchMode && languageCatalogError"
              class="secondary"
              type="button"
              @click="loadLanguageCatalog"
            >
              {{ $t('submission.retryLanguages') }}
            </button>
            <label>
              <span>{{ $t('submission.dateFrom') }}</span>
              <input v-model="dateFrom" type="date" />
            </label>
            <label>
              <span>{{ $t('submission.dateThrough') }}</span>
              <input v-model="dateThrough" type="date" />
            </label>
            <p
              v-if="invalidDateRange"
              class="submission-filter-error"
              role="alert"
            >
              {{ $t('submission.invalidDateRange') }}
            </p>
          </template>
        </SearchPanel>
      </template>

      <template v-if="isBatchMode">
        <div v-if="batchLoading" />
        <div v-else-if="batchError" class="card status-card">
          <button class="primary" type="button" @click="retrySubmissions">
            {{ $t('common.retry') }}
          </button>
        </div>
        <div v-else-if="!batches.length" class="card status-card">
          {{ $t('common.empty') }}
        </div>
        <div v-else class="card data-table">
          <div class="admin-batch-list">
            <article
              v-for="batch in batches"
              :key="batch.id"
              class="admin-batch-row"
            >
              <RouterLink
                class="admin-batch-name"
                :to="{
                  path: `/admin/submissions/batches/${encodeURIComponent(batch.id)}`,
                  query: { returnTo: route.fullPath },
                }"
                >{{ batch.name || batch.contestTitle }}</RouterLink
              >
              <span>{{ batch.ownerName }}</span
              ><span
                class="batch-status-badge"
                :class="`is-${batch.status}`"
                >{{ $t(batchStatusKey(batch.status)) }}</span
              >
              <span
                >{{ batch.totalContestants }}
                {{ $t('adminBatch.contestants') }} · {{ batch.totalSolutions }}
                {{ $t('adminBatch.solutions') }} · {{ batch.totalProblems }}
                {{ $t('adminBatch.problems') }}</span
              >
              <span
                >{{ batch.skippedCount }} {{ $t('adminBatch.skipped') }}</span
              >
              <time>{{ new Date(batch.createdAt).toLocaleString() }}</time>
            </article>
          </div>
          <PaginationBar
            :page="batchPage"
            :pages="batchPages"
            :total="batchTotal"
            @update:page="goBatchPage"
          />
        </div>
      </template>
      <template v-else-if="isLoading" />
      <div v-else-if="hasError" class="card status-card">
        <button class="primary" type="button" @click="retrySubmissions">
          {{ $t('common.retry') }}
        </button>
      </div>
      <div v-else-if="submissions.length === 0" class="card status-card">
        {{ $t('common.empty') }}
      </div>
      <div v-else class="card data-table">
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
.submission-scope-options,
.admin-submission-kinds {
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
.admin-batch-list {
  display: grid;
}
.admin-batch-row {
  display: grid;
  grid-template-columns:
    minmax(120px, 1fr) minmax(90px, 0.7fr) auto minmax(190px, 1.3fr)
    auto auto;
  gap: 12px;
  align-items: center;
  padding: 12px;
  border-bottom: 1px solid var(--border);
  font-size: 0.85rem;
}
.admin-batch-name {
  font-weight: 600;
}
.batch-status-badge {
  display: inline-flex;
  align-items: center;
  width: fit-content;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 0.78rem;
  font-weight: 600;
}
.batch-status-badge.is-queued {
  color: #64748b;
  background: color-mix(in srgb, #64748b 14%, transparent);
}
.batch-status-badge.is-running {
  color: light-dark(#0284c7, #38bdf8);
  background: color-mix(in srgb, #38bdf8 16%, transparent);
}
.batch-status-badge.is-preparing {
  color: light-dark(#b45309, #fbbf24);
  background: color-mix(in srgb, #f59e0b 16%, transparent);
}
.batch-status-badge.is-done {
  color: #15803d;
  background: color-mix(in srgb, #22c55e 14%, transparent);
}
.batch-status-badge.is-failed {
  color: light-dark(#dc2626, #f87171);
  background: color-mix(in srgb, #ef4444 14%, transparent);
}
@media (max-width: 760px) {
  .admin-batch-row {
    grid-template-columns: 1fr auto;
    gap: 6px 12px;
  }
  .admin-batch-row > :nth-child(n + 2) {
    grid-column: 1 / -1;
  }
}
</style>
