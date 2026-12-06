<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { useAuthStore } from '../features/auth/stores/auth'
import {
  adminSubmissionApi,
  type AdminBatchDetail,
} from '../features/submission/admin-api'
import PaginationBar from '../shared/components/PaginationBar.vue'
import type { ContestBatchLog } from '../features/contest/types'
import VerdictBadge from '../shared/components/VerdictBadge.vue'
import { formatScore } from '../shared/format/score'

const route = useRoute()
const { t } = useI18n()
const auth = useAuthStore()
const detail = ref<AdminBatchDetail | null>(null)
const detailBusy = ref(false)
const logs = ref<ContestBatchLog[]>([])
const activePrograms = ref<
  Array<{
    contestant: string
    label: string
    phase: string
    completed: number
    total: number
  }>
>([])
const page = ref(Number(route.query.page) || 1)
const loading = ref(false)
const failed = ref(false)
const logCursor = ref(0)
const logMore = ref(true)
let loadingLogs = false
const logScrollTop = ref(0)
const logViewportHeight = ref(320)
const logRowHeight = 48
const logWindow = computed(() => {
  const start = Math.max(0, Math.floor(logScrollTop.value / logRowHeight) - 4)
  const end = Math.min(
    logs.value.length,
    start + Math.ceil(logViewportHeight.value / logRowHeight) + 8,
  )
  return {
    items: logs.value.slice(start, end),
    before: start * logRowHeight,
    after: Math.max(0, (logs.value.length - end) * logRowHeight),
  }
})
const batchId = String(route.params.batchId)
const returnTo =
  typeof route.query.returnTo === 'string' &&
  route.query.returnTo.startsWith('/admin/submissions') &&
  !route.query.returnTo.startsWith('//')
    ? route.query.returnTo
    : '/admin/submissions?kind=batch'
let pollTimer: number | undefined
const skipReasonKey = (reason: string) =>
  ({
    unsupported_file: 'contest.batch.skipReason.unsupported_file',
    source_too_large: 'contest.batch.skipReason.source_too_large',
    unmatched_problem: 'contest.batch.skipReason.unmatched_problem',
    invalid_layout: 'contest.batch.skipReason.invalid_layout',
    invalid_contestant: 'contest.batch.skipReason.invalid_contestant',
    duplicate_source: 'contest.batch.skipReason.duplicate_source',
    ambiguous_contestant: 'contest.batch.skipReason.ambiguous_contestant',
  })[reason] ?? 'adminBatch.skipped'
const programPhaseKey = (phase: string) =>
  phase === 'compiling'
    ? 'contest.batch.phase.compiling'
    : 'contest.batch.phase.judging'
const batchStatusKey = (status: string) =>
  status === 'queued'
    ? 'contest.batch.status.queued'
    : status === 'running'
      ? 'contest.batch.status.running'
      : 'contest.batch.status.done'
function scoreTone(score: number, maxScore: number) {
  if (!Number.isFinite(score) || !Number.isFinite(maxScore) || maxScore <= 0)
    return 'neutral'
  if (score >= maxScore) return 'full'
  if (score > 0) return 'partial'
  return 'zero'
}
async function load(target = page.value, quiet = false) {
  if (detailBusy.value) return
  detailBusy.value = true
  if (!quiet) {
    loading.value = true
    failed.value = false
  }
  try {
    detail.value = await adminSubmissionApi.batch(batchId, target)
    page.value = target
  } catch {
    if (!quiet) failed.value = true
  } finally {
    detailBusy.value = false
    loading.value = false
  }
}
async function loadLogs() {
  if (loadingLogs || (!logMore.value && detail.value?.batch.status === 'done'))
    return
  loadingLogs = true
  try {
    const result = await adminSubmissionApi.batchLog(batchId, logCursor.value)
    const lastCursor = logs.value.at(-1)?.cursor ?? -1
    if (result.logs.every((entry) => entry.cursor > lastCursor))
      logs.value.push(...result.logs)
    else {
      const byCursor = new Map(logs.value.map((entry) => [entry.cursor, entry]))
      for (const entry of result.logs) byCursor.set(entry.cursor, entry)
      logs.value = [...byCursor.values()].sort(
        (left, right) => left.cursor - right.cursor,
      )
    }
    activePrograms.value = result.activePrograms
    logCursor.value = result.nextCursor
    logMore.value = result.hasMore
  } catch {
    /* The next scroll or poll retries the log request. */
  } finally {
    loadingLogs = false
  }
}
function onLogScroll(event: Event) {
  const node = event.currentTarget as HTMLElement
  logScrollTop.value = node.scrollTop
  logViewportHeight.value = node.clientHeight
  if (node.scrollTop + node.clientHeight >= node.scrollHeight - 80)
    void loadLogs()
}
onMounted(() => {
  if (auth.user?.role === 'admin') {
    void load()
    void loadLogs()
    pollTimer = window.setInterval(() => {
      if (!document.hidden && detail.value?.batch.status !== 'done') {
        void load(page.value, true)
        void loadLogs()
      }
    }, 2500)
  }
})
onUnmounted(() => {
  if (pollTimer) window.clearInterval(pollTimer)
})
</script>

<template>
  <section v-if="auth.user?.role === 'admin'" class="page admin-batch-page">
    <header class="batch-heading">
      <RouterLink class="back-link" :to="returnTo"
        >← {{ t('common.back') }}</RouterLink
      >
      <h2>{{ detail?.batch.contestTitle || t('adminBatch.title') }}</h2>
      <span v-if="detail" class="batch-status">{{
        t(batchStatusKey(detail.batch.status))
      }}</span>
    </header>
    <p v-if="detail" class="batch-summary">
      {{ detail.batch.ownerName }} · {{ detail.batch.totalContestants }}
      {{ t('adminBatch.contestants') }} · {{ detail.batch.totalSolutions }}
      {{ t('adminBatch.solutions') }} · {{ detail.batch.skippedCount }}
      {{ t('adminBatch.skipped') }}
    </p>
    <div v-if="loading && !detail" class="card">{{ t('common.loading') }}</div>
    <div v-else-if="failed" class="card">
      <button class="primary" @click="load()">{{ t('common.retry') }}</button>
    </div>
    <div v-else-if="detail" class="card data-table">
      <div class="batch-table-scroll" tabindex="0">
        <table>
          <thead>
            <tr>
              <th>{{ t('adminBatch.contestant') }}</th>
              <th v-for="label in detail.problemLabels" :key="label">
                {{ label }}
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="contestant in detail.contestants" :key="contestant.name">
              <th>{{ contestant.name }}</th>
              <td v-for="label in detail.problemLabels" :key="label">
                <template
                  v-for="(program, index) in contestant.programs.filter(
                    (item) => item.label === label,
                  )"
                  :key="`${label}-${index}`"
                >
                  <RouterLink
                    v-if="program.submissionId"
                    class="program-link"
                    :to="`/submissions/${encodeURIComponent(program.submissionId)}`"
                  >
                    <VerdictBadge
                      size="sm"
                      :status="program.status"
                      :verdict="program.verdict"
                    />
                    <strong
                      class="program-score"
                      :class="`program-score--${scoreTone(program.score, program.maxScore)}`"
                      >{{ formatScore(program.score)
                      }}<small>
                        / {{ formatScore(program.maxScore) }}</small
                      ></strong
                    >
                  </RouterLink>
                  <button
                    v-else
                    class="program-link legacy"
                    type="button"
                    disabled
                    :title="t('adminBatch.noSubmissionId')"
                  >
                    <VerdictBadge
                      size="sm"
                      :status="program.status"
                      :verdict="program.verdict"
                    />
                    <strong
                      class="program-score"
                      :class="`program-score--${scoreTone(program.score, program.maxScore)}`"
                      >{{ formatScore(program.score)
                      }}<small>
                        / {{ formatScore(program.maxScore) }}</small
                      ></strong
                    >
                  </button>
                </template>
                <button
                  v-if="
                    !contestant.programs.some((item) => item.label === label)
                  "
                  class="program-link missing"
                  disabled
                  type="button"
                >
                  {{ t('adminBatch.missing') }}
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <PaginationBar
        :page="detail.page"
        :pages="Math.max(1, Math.ceil(detail.total / detail.pageSize))"
        :total="detail.total"
        @update:page="load"
      />
    </div>
    <section class="batch-log">
      <h2>{{ t('adminBatch.log') }}</h2>
      <ol @scroll.passive="onLogScroll">
        <li
          :style="{ height: `${logWindow.before}px`, padding: 0, border: 0 }"
          aria-hidden="true"
        />
        <li
          v-for="entry in logWindow.items"
          :key="entry.cursor"
          :class="{ skipped: entry.kind === 'skipped' }"
        >
          <template v-if="entry.kind === 'result'"
            ><time>{{ new Date(entry.finishedAt).toLocaleString() }}</time> ·
            {{ entry.contestant }} · {{ entry.label }} · {{ entry.verdict }} ·
            {{ entry.score }}/{{ entry.maxScore }}</template
          >
          <template v-else
            ><time>{{ new Date(entry.finishedAt).toLocaleString() }}</time> ·
            {{ t('adminBatch.skipped') }} ·
            <strong :title="entry.path">{{ entry.path }}</strong> ·
            {{ t(skipReasonKey(entry.reason)) }}</template
          >
        </li>
        <li
          :style="{ height: `${logWindow.after}px`, padding: 0, border: 0 }"
          aria-hidden="true"
        />
      </ol>
    </section>
    <section v-if="activePrograms.length" class="active-programs">
      <h2>{{ t('adminBatch.activePrograms') }}</h2>
      <p
        v-for="program in activePrograms"
        :key="`${program.contestant}-${program.label}`"
      >
        {{ program.contestant }} · {{ program.label }} ·
        {{ t(programPhaseKey(program.phase)) }} · {{ program.completed }}/{{
          program.total
        }}
        <progress
          :value="program.completed"
          :max="program.total"
          :aria-label="`${program.contestant} ${program.label}`"
        />
      </p>
    </section>
  </section>
</template>

<style scoped>
.admin-batch-page {
  display: grid;
  gap: 12px;
}
.batch-heading {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.batch-heading h2 {
  margin: 0;
  font-size: 1.15rem;
}
.batch-status {
  border-radius: 999px;
  padding: 3px 9px;
  background: color-mix(in srgb, var(--primary) 12%, transparent);
}
.batch-summary {
  margin: 0;
  color: var(--text-muted);
}
.batch-table-scroll {
  overflow-x: auto;
  overscroll-behavior-inline: contain;
}
table {
  width: max-content;
  min-width: 100%;
  border-collapse: collapse;
  font-size: 0.875rem;
}
th,
td {
  padding: 8px;
  border-bottom: 1px solid var(--border);
  text-align: left;
  white-space: nowrap;
}
.program-link {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  margin: 2px;
  padding: 4px 7px;
  border: 1px solid var(--border);
  border-radius: 5px;
  color: inherit;
  background: var(--surface);
  text-decoration: none;
  font: inherit;
  font-size: 0.78rem;
  min-height: 34px;
}
.program-score {
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.program-score small {
  color: var(--text-muted);
  font-weight: 500;
}
.program-score--full {
  color: #2f9e6e;
}
.program-score--partial {
  color: #b8860b;
}
.program-score--zero {
  color: var(--danger);
}
.program-link.missing,
.program-link.legacy {
  opacity: 0.6;
}
.program-link.missing {
  color: var(--text-muted);
  cursor: default;
}
.batch-log ol {
  height: 320px;
  overflow: auto;
  padding-left: 24px;
  font-size: 0.8rem;
}
.batch-log li {
  height: 48px;
  padding: 4px 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.batch-log li.skipped {
  color: var(--danger);
}
.log-hint {
  color: var(--text-muted);
  font-size: 0.8rem;
}
</style>
