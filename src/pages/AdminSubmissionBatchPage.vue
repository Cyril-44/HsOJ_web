<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { useAuthStore } from '../features/auth/stores/auth'
import {
  adminSubmissionApi,
  type AdminBatchDetail,
  type AdminBatchProgram,
} from '../features/submission/admin-api'
import type { ContestBatchLog } from '../features/contest/types'
import VerdictBadge from '../shared/components/VerdictBadge.vue'
import { formatScore } from '../shared/format/score'

type BatchAdminTab = 'contestants' | 'logs'

const route = useRoute()
const router = useRouter()
const { t } = useI18n()
const auth = useAuthStore()
const activeTab = ref<BatchAdminTab>(
  route.query.tab === 'logs' ? 'logs' : 'contestants',
)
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
const loading = ref(false)
const failed = ref(false)
const logCursor = ref(0)
const logMore = ref(true)
let loadingLogs = false
const logScrollEl = ref<HTMLElement | null>(null)
const logScrollTop = ref(0)
const logViewportHeight = ref(420)
const logRowHeight = 44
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

function programsForLabel(programs: AdminBatchProgram[], label: string) {
  const folded = label.toLowerCase()
  return programs.filter((item) => item.label.toLowerCase() === folded)
}

const submissionIdByEntry = computed(() => {
  const map = new Map<string, string>()
  for (const contestant of detail.value?.contestants ?? []) {
    const cFold = contestant.name.toLowerCase()
    for (const program of contestant.programs) {
      if (program.submissionId) {
        map.set(
          `${cFold}\x00${program.label.toLowerCase()}`,
          program.submissionId,
        )
      }
    }
  }
  return map
})

function logSubmissionId(
  contestant: string,
  label: string,
): string | undefined {
  return submissionIdByEntry.value.get(
    `${contestant.toLowerCase()}\x00${label.toLowerCase()}`,
  )
}

function formatLogTime(iso: string) {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString()
}

function selectTab(next: BatchAdminTab) {
  activeTab.value = next
  const query = { ...route.query }
  if (next === 'logs') query.tab = 'logs'
  else delete query.tab
  void router.replace({ query })
  if (next === 'logs') {
    void nextTick(() => {
      if (logScrollEl.value) {
        logViewportHeight.value = logScrollEl.value.clientHeight || 420
        logScrollTop.value = logScrollEl.value.scrollTop
      }
    })
  }
}

async function load(quiet = false) {
  if (detailBusy.value) return
  detailBusy.value = true
  if (!quiet) {
    loading.value = true
    failed.value = false
  }
  try {
    detail.value = await adminSubmissionApi.batch(batchId)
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
      const byCursor = new Map(
        logs.value.map((entry) => [entry.cursor, entry]),
      )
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
        void load(true)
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

    <div
      v-if="detail"
      class="admin-batch-tabs"
      role="tablist"
      :aria-label="t('adminBatch.title')"
    >
      <button
        id="admin-batch-tab-contestants"
        type="button"
        role="tab"
        class="admin-batch-tab"
        :class="{ 'is-active': activeTab === 'contestants' }"
        :aria-selected="activeTab === 'contestants'"
        aria-controls="admin-batch-panel-contestants"
        @click="selectTab('contestants')"
      >
        <span>{{ t('adminBatch.contestantsTab') }}</span>
        <span class="tab-count">{{ detail.contestants.length }}</span>
      </button>
      <button
        id="admin-batch-tab-logs"
        type="button"
        role="tab"
        class="admin-batch-tab"
        :class="{ 'is-active': activeTab === 'logs' }"
        :aria-selected="activeTab === 'logs'"
        aria-controls="admin-batch-panel-logs"
        @click="selectTab('logs')"
      >
        <span>{{ t('adminBatch.log') }}</span>
        <span class="tab-count">{{ logs.length }}</span>
      </button>
    </div>

    <div v-if="loading && !detail" class="card">{{ t('common.loading') }}</div>
    <div v-else-if="failed" class="card">
      <button class="primary" type="button" @click="load()">
        {{ t('common.retry') }}
      </button>
    </div>
    <template v-else-if="detail">
      <div
        v-show="activeTab === 'contestants'"
        id="admin-batch-panel-contestants"
        role="tabpanel"
        aria-labelledby="admin-batch-tab-contestants"
        class="card data-table"
      >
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
              <tr
                v-for="contestant in detail.contestants"
                :key="contestant.name"
              >
                <th>{{ contestant.name }}</th>
                <td v-for="label in detail.problemLabels" :key="label">
                  <template
                    v-for="(program, index) in programsForLabel(
                      contestant.programs,
                      label,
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
                      programsForLabel(contestant.programs, label).length === 0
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
      </div>

      <section
        v-show="activeTab === 'logs'"
        id="admin-batch-panel-logs"
        role="tabpanel"
        aria-labelledby="admin-batch-tab-logs"
        class="batch-log card"
      >
        <div v-if="activePrograms.length" class="active-programs">
          <h3>{{ t('adminBatch.activePrograms') }}</h3>
          <div
            v-for="program in activePrograms"
            :key="`${program.contestant}-${program.label}`"
            class="active-program-row"
          >
            <strong>{{ program.contestant }}</strong>
            <span class="log-problem-label">{{ program.label }}</span>
            <span>{{ t(programPhaseKey(program.phase)) }}</span>
            <progress
              :value="program.completed"
              :max="Math.max(1, program.total)"
              :aria-label="`${program.contestant} ${program.label}`"
            />
            <span class="program-count"
              >{{ program.completed }} / {{ program.total }}</span
            >
          </div>
        </div>

        <div
          ref="logScrollEl"
          class="batch-log-scroll"
          tabindex="0"
          @scroll.passive="onLogScroll"
        >
          <table class="batch-log-table">
            <colgroup>
              <col class="col-width-time" />
              <col class="col-width-code" />
              <col class="col-width-problem" />
              <col class="col-width-status" />
            </colgroup>
            <thead>
              <tr>
                <th>{{ t('adminBatch.logColumns.time') }}</th>
                <th>{{ t('adminBatch.logColumns.code') }}</th>
                <th>{{ t('adminBatch.logColumns.problem') }}</th>
                <th>{{ t('adminBatch.logColumns.status') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-if="logWindow.before > 0"
                class="log-spacer-row"
                :style="{ height: `${logWindow.before}px` }"
                aria-hidden="true"
              >
                <td colspan="4" />
              </tr>
              <tr v-if="logs.length === 0" class="log-empty-row">
                <td colspan="4" class="muted">{{ t('contest.batch.noLogs') }}</td>
              </tr>
              <tr
                v-for="entry in logWindow.items"
                :key="entry.cursor"
                class="batch-log-row"
                :class="{ skipped: entry.kind === 'skipped' }"
              >
                <td class="col-time">
                  <time>{{ formatLogTime(entry.finishedAt) }}</time>
                </td>
                <template v-if="entry.kind === 'result'">
                  <td class="col-code">
                    <strong>{{ entry.contestant }}</strong>
                  </td>
                  <td class="col-problem">
                    <span class="log-problem-label">{{ entry.label }}</span>
                  </td>
                  <td class="col-status">
                    <RouterLink
                      v-if="logSubmissionId(entry.contestant, entry.label)"
                      class="program-link log-status-link"
                      :to="`/submissions/${encodeURIComponent(logSubmissionId(entry.contestant, entry.label)!)}`"
                    >
                      <VerdictBadge
                        size="sm"
                        status="done"
                        :verdict="entry.verdict"
                      />
                      <strong
                        class="program-score"
                        :class="`program-score--${scoreTone(entry.score, entry.maxScore)}`"
                        >{{ formatScore(entry.score)
                        }}<small>
                          / {{ formatScore(entry.maxScore) }}</small
                        ></strong
                      >
                    </RouterLink>
                    <div v-else class="log-status-cell">
                      <VerdictBadge
                        size="sm"
                        status="done"
                        :verdict="entry.verdict"
                      />
                      <strong
                        class="program-score"
                        :class="`program-score--${scoreTone(entry.score, entry.maxScore)}`"
                        >{{ formatScore(entry.score)
                        }}<small>
                          / {{ formatScore(entry.maxScore) }}</small
                        ></strong
                      >
                    </div>
                  </td>
                </template>
                <template v-else>
                  <td class="col-code muted">—</td>
                  <td class="col-problem">
                    <span class="log-skip-path" :title="entry.path">{{
                      entry.path
                    }}</span>
                  </td>
                  <td class="col-status">
                    <span class="log-skip-reason"
                      >{{ t('contest.batch.skipped') }} ·
                      {{ t(skipReasonKey(entry.reason)) }}</span
                    >
                  </td>
                </template>
              </tr>
              <tr
                v-if="logWindow.after > 0"
                class="log-spacer-row"
                :style="{ height: `${logWindow.after}px` }"
                aria-hidden="true"
              >
                <td colspan="4" />
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </template>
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
  color: var(--muted);
}
.admin-batch-tabs {
  display: flex;
  align-items: center;
  gap: 6px;
  border-bottom: 1px solid var(--border);
  padding-bottom: 0;
}
.admin-batch-tab {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 8px 16px;
  border: 0;
  border-bottom: 2px solid transparent;
  border-radius: 6px 6px 0 0;
  background: transparent;
  color: var(--muted);
  font: inherit;
  font-size: 0.9rem;
  font-weight: 600;
  cursor: pointer;
  transition:
    color 0.15s ease,
    border-color 0.15s ease,
    background-color 0.15s ease;
}
.admin-batch-tab:hover {
  color: var(--text);
  background: var(--surface-muted);
}
.admin-batch-tab.is-active {
  color: var(--primary);
  border-bottom-color: var(--primary);
}
.tab-count {
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--surface-muted);
  font-size: 0.76rem;
  font-variant-numeric: tabular-nums;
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
  padding: 8px 10px;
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
  color: var(--muted);
  font-weight: 500;
}
.program-score--full {
  color: #2f9e6e;
}
.program-score--partial {
  color: #b8860b;
}
.program-score--zero {
  color: var(--danger, #dc2626);
}
.program-link.missing,
.program-link.legacy {
  opacity: 0.6;
}
.program-link.missing {
  color: var(--muted);
  cursor: default;
}
.batch-log.card {
  padding: 0;
  overflow: hidden;
  display: grid;
}
.active-programs {
  padding: 12px 14px;
  border-bottom: 1px solid var(--border);
  display: grid;
  gap: 8px;
}
.active-programs h3 {
  margin: 0;
  font-size: 0.88rem;
}
.active-program-row {
  display: grid;
  grid-template-columns: 150px 96px 76px minmax(120px, 1fr) 72px;
  align-items: center;
  gap: 10px;
  font-size: 0.82rem;
}
.active-program-row progress {
  width: 100%;
  accent-color: var(--primary);
}
.program-count {
  font-variant-numeric: tabular-nums;
  color: var(--muted);
  text-align: right;
}
.batch-log-scroll {
  max-height: 460px;
  overflow: auto;
}
.batch-log-table {
  width: 100%;
  min-width: 680px;
  table-layout: fixed;
  font-size: 0.84rem;
}
.col-width-time {
  width: 190px;
}
.col-width-code {
  width: 150px;
}
.col-width-problem {
  width: 240px;
}
.col-width-status {
  width: auto;
}
.batch-log-table td {
  overflow: hidden;
  text-overflow: ellipsis;
}
.log-status-link {
  margin: 0;
  min-height: 30px;
  padding: 3px 8px;
}
.log-status-link:hover {
  border-color: var(--primary);
}
.batch-log-table thead th {
  position: sticky;
  top: 0;
  z-index: 1;
  background: var(--surface);
  font-weight: 600;
  color: var(--muted);
}
.batch-log-row {
  height: 44px;
}
.log-spacer-row td {
  padding: 0;
  border: 0;
}
.log-empty-row td {
  padding: 20px;
  text-align: center;
}
.col-time {
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}
.log-problem-label {
  display: inline-block;
  padding: 1px 7px;
  border-radius: 4px;
  background: var(--surface-muted);
  font-weight: 600;
}
.log-status-cell {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}
.log-skip-path {
  display: inline-block;
  max-width: 340px;
  overflow: hidden;
  text-overflow: ellipsis;
  vertical-align: bottom;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 0.8rem;
}
.batch-log-row.skipped .log-skip-reason {
  color: var(--danger, #dc2626);
  font-weight: 500;
}
</style>
