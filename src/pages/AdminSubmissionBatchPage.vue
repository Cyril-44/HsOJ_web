<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { useAuthStore } from '../features/auth/stores/auth'
import ReasonAction from '../shared/components/ReasonAction.vue'
import { contestApi } from '../features/contest/api'
import { getApiErrorMessage } from '../shared/api/http'
import { notify } from '../shared/notifications/notifications'
import {
  adminSubmissionApi,
  type AdminBatchDetail,
  type AdminBatchProgram,
} from '../features/submission/admin-api'
import type { ContestBatch, ContestBatchLog } from '../features/contest/types'
import BatchScoreboardTable from '../features/contest/components/BatchScoreboardTable.vue'
import BatchJudgingLog from '../features/contest/components/BatchJudgingLog.vue'
import {
  computeCompetitionRanks,
  createBatchLogLedger,
  ledgerRows,
  reconcileBatchLogLedger,
  type BatchScoreboardCell,
  type BatchScoreboardRow,
} from '../features/contest/batch-log-model'
import {
  ADMIN_CAPABILITIES,
  hasAdminCapability,
} from '../features/admin/capabilities'

type BatchAdminTab = 'contestants' | 'logs'

const route = useRoute()
const router = useRouter()
const { t } = useI18n()
const auth = useAuthStore()
const terminating = ref(false)
const isPlatformAdmin = computed(() => auth.user?.role === 'admin')
const canViewAdminSubmissions = computed(() =>
  hasAdminCapability(auth.user, ADMIN_CAPABILITIES.submissions),
)
const activeTab = ref<BatchAdminTab>(
  route.query.tab === 'logs' ? 'logs' : 'contestants',
)
const detail = ref<AdminBatchDetail | null>(null)
const canTerminateBatch = computed(() => {
  const batch = detail.value?.batch
  return Boolean(
    batch &&
      (batch.canTerminate || isPlatformAdmin.value) &&
      ['preparing', 'queued', 'running'].includes(batch.status),
  )
})
const detailBusy = ref(false)
const logs = ref<ContestBatchLog[]>([])
const activePrograms = ref<ContestBatch['activePrograms']>([])
const logLedger = ref(createBatchLogLedger())
const loading = ref(false)
const failed = ref(false)
const logCursor = ref(0)
const logMore = ref(true)
let loadingLogs = false
const logPanelRef = ref<InstanceType<typeof BatchJudgingLog> | null>(null)
const batchId = String(route.params.batchId)
const returnTo =
  typeof route.query.returnTo === 'string' &&
  route.query.returnTo.startsWith('/admin/submissions') &&
  !route.query.returnTo.startsWith('//')
    ? route.query.returnTo
    : '/admin/submissions?kind=batch'
let pollTimer: number | undefined

const batchStatusKey = (status: string) =>
  status === 'preparing' || status === 'failed' || status === 'terminated'
    ? `contest.batch.status.${status}`
    : status === 'queued'
      ? 'contest.batch.status.queued'
      : status === 'running'
        ? 'contest.batch.status.running'
        : 'contest.batch.status.done'

const orderedLabels = computed(() => detail.value?.problemLabels ?? [])

const activeProgramMap = computed(() => {
  const map = new Map<
    string,
    { phase: string; completed: number; total: number; submissionId?: string }
  >()
  if (detail.value?.batch.status === 'terminated') return map
  for (const p of activePrograms.value) {
    map.set(`${p.contestant.toLowerCase()}\x00${p.label.toLowerCase()}`, {
      phase: p.phase,
      completed: p.completed,
      total: p.total,
      submissionId: p.submissionId,
    })
  }
  return map
})

const scoreboardRows = computed<BatchScoreboardRow[]>(() => {
  const current = detail.value
  if (!current) return []
  const labels = orderedLabels.value
  const baseRows: Array<Omit<BatchScoreboardRow, 'rank'>> = []

  for (const contestant of current.contestants) {
    const cFold = contestant.name.toLowerCase()
    const byLabel = new Map<string, AdminBatchProgram>()
    for (const prog of contestant.programs) {
      byLabel.set(prog.label.toLowerCase(), prog)
    }

    let totalScore = 0
    const cells: BatchScoreboardCell[] = labels.map((label) => {
      const lFold = label.toLowerCase()
      const key = `${cFold}\x00${lFold}`
      const active = activeProgramMap.value.get(key)
      const prog = byLabel.get(lFold)
      if (!prog && !active) {
        return {
          label,
          present: false,
          status: '',
          verdict: '',
          score: 0,
          maxScore: 0,
        }
      }
      if (!prog && active) {
        return {
          label,
          present: true,
          submissionId: active.submissionId,
          status: 'running',
          verdict: active.phase,
          score: 0,
          maxScore: 0,
          active,
        }
      }
      const terminated =
        current.batch.status === 'terminated' &&
        (prog!.status === 'queued' || prog!.status === 'running')
      const finished = prog!.status === 'done' || prog!.status === 'failed'
      if (finished && Number.isFinite(prog!.score)) totalScore += prog!.score
      return {
        label,
        present: true,
        submissionId: prog!.submissionId ?? active?.submissionId,
        status: terminated
          ? 'terminated'
          : finished
            ? prog!.status
            : active
              ? 'running'
              : prog!.status,
        verdict: prog!.verdict,
        score: prog!.score,
        maxScore: prog!.maxScore,
        active: finished ? undefined : active,
      }
    })

    baseRows.push({
      contestant: contestant.name,
      totalScore: Math.round(totalScore * 100) / 100,
      cells,
    })
  }

  return computeCompetitionRanks(baseRows)
})

const unifiedLogRows = computed(() => ledgerRows(logLedger.value))

function reconcileLedger() {
  const batchStatus = detail.value?.batch.status ?? ''
  logLedger.value = reconcileBatchLogLedger(logLedger.value, {
    logs: logs.value,
    activePrograms: activePrograms.value,
    batchDone: ['done', 'failed', 'terminated'].includes(batchStatus),
    hasMore: logMore.value,
  })
}

function selectTab(next: BatchAdminTab) {
  activeTab.value = next
  const query = { ...route.query }
  if (next === 'logs') query.tab = 'logs'
  else delete query.tab
  void router.replace({ query })
  if (next === 'logs') {
    void nextTick(() => {
      logPanelRef.value?.syncViewport(true)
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
    reconcileLedger()
  } catch {
    if (!quiet) failed.value = true
  } finally {
    detailBusy.value = false
    loading.value = false
  }
}

async function loadLogs() {
  if (
    loadingLogs ||
    (!logMore.value &&
      ['done', 'failed', 'terminated'].includes(detail.value?.batch.status ?? ''))
  )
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
    reconcileLedger()
    void nextTick(() => {
      logPanelRef.value?.syncViewport()
    })
  } catch {
    /* The next scroll or poll retries the log request. */
  } finally {
    loadingLogs = false
  }
}

async function terminateBatch(reason: string) {
  const current = detail.value
  if (!current || !canTerminateBatch.value || terminating.value) return
  const routeBatchId = String(route.params.batchId)
  if (routeBatchId !== current.batch.id) return
  terminating.value = true
  try {
    const updated = await contestApi.terminateBatchTest(
      current.batch.contestId,
      current.batch.id,
      reason,
    )
    if (
      String(route.params.batchId) !== routeBatchId ||
      detail.value?.batch.id !== current.batch.id
    ) return
    detail.value = {
      ...current,
      batch: { ...current.batch, ...updated },
    }
    const byCursor = new Map(logs.value.map((entry) => [entry.cursor, entry]))
    for (const entry of updated.logs ?? []) byCursor.set(entry.cursor, entry)
    logs.value = [...byCursor.values()].sort(
      (left, right) => left.cursor - right.cursor,
    )
    logCursor.value = Math.max(logCursor.value, updated.nextCursor)
    logMore.value = logMore.value || updated.hasMore
    activePrograms.value = updated.activePrograms ?? []
    reconcileLedger()
    notify(t('adminBatch.terminated'), 'success')
    await loadLogs()
  } catch (cause) {
    if (
      String(route.params.batchId) === routeBatchId &&
      detail.value?.batch.id === current.batch.id
    ) notify(getApiErrorMessage(cause), 'error')
  } finally {
    terminating.value = false
  }
}

onMounted(() => {
  if (canViewAdminSubmissions.value) {
    void load()
    void loadLogs()
    pollTimer = window.setInterval(() => {
      if (
        !document.hidden &&
        !['done', 'failed'].includes(detail.value?.batch.status ?? '') &&
        (detail.value?.batch.status !== 'terminated' || logMore.value)
      ) {
        if (detail.value?.batch.status !== 'terminated') void load(true)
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
  <section v-if="canViewAdminSubmissions" class="page admin-batch-page">
    <header class="batch-heading">
      <RouterLink class="back-link" :to="returnTo"
        >← {{ t('common.back') }}</RouterLink
      >
      <h2>{{ detail?.batch.name || detail?.batch.contestTitle || t('adminBatch.title') }}</h2>
      <span
        v-if="detail"
        class="batch-status"
        :class="`is-${detail.batch.status}`"
        >{{ t(batchStatusKey(detail.batch.status)) }}</span
      >
      <ReasonAction
        v-if="canTerminateBatch"
        :action-label="t('adminBatch.terminate')"
        :auto-reason="t('adminBatch.terminateReason')"
        button-class="danger"
        :disabled="terminating"
        @run="terminateBatch"
      />
    </header>
    <p v-if="detail" class="batch-summary">
      <template
        v-if="
          detail.batch.name &&
          detail.batch.contestTitle &&
          detail.batch.name !== detail.batch.contestTitle
        "
        >{{ detail.batch.contestTitle }} · </template
      >{{ detail.batch.ownerName }} · {{ detail.batch.totalContestants }}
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
        class="batch-scoreboard-wrap"
      >
        <BatchScoreboardTable
          :rows="scoreboardRows"
          :labels="orderedLabels"
          :loading="loading"
        />
      </div>

      <section
        v-show="activeTab === 'logs'"
        id="admin-batch-panel-logs"
        role="tabpanel"
        aria-labelledby="admin-batch-tab-logs"
        class="batch-log-wrap"
      >
        <BatchJudgingLog
          ref="logPanelRef"
          :rows="unifiedLogRows"
          :loading="loading"
          :has-more="logMore"
          :aria-label="t('adminBatch.log')"
          @load-more="loadLogs"
        />
      </section>
    </template>
  </section>
</template>

<style scoped>
.admin-batch-page {
  display: grid;
  gap: 12px;
  min-width: 0;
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
  font-size: 0.8rem;
  font-weight: 600;
}
.batch-status.is-queued {
  color: #64748b;
  background: color-mix(in srgb, #64748b 14%, transparent);
}
.batch-status.is-running {
  color: light-dark(#0284c7, #38bdf8);
  background: color-mix(in srgb, #38bdf8 16%, transparent);
}
.batch-status.is-preparing {
  color: light-dark(#b45309, #fbbf24);
  background: color-mix(in srgb, #f59e0b 16%, transparent);
}
.batch-status.is-done {
  color: #15803d;
  background: color-mix(in srgb, #22c55e 14%, transparent);
}
.batch-status.is-failed {
  color: light-dark(#dc2626, #f87171);
  background: color-mix(in srgb, #ef4444 14%, transparent);
}
.batch-status.is-terminated {
  color: #64748b;
  background: color-mix(in srgb, #64748b 14%, transparent);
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
.batch-scoreboard-wrap,
.batch-log-wrap {
  min-width: 0;
}
</style>
