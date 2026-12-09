<script setup lang="ts">
import axios from 'axios'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useAuthStore } from '../features/auth/stores/auth'
import { judgeAdminApi } from '../features/admin/api'
import type {
  AdminJudgeQueueItem,
  AdminJudgeQueueStatus,
  AdminJudgeWorker,
} from '../features/admin/types'
import {
  elapsedSecondsBetween,
  extractApiErrorCode,
  formatBytes,
  formatCompactDuration,
  formatCpuList,
  isRetryableTerminateError,
} from '../features/admin/judge-format'
import { languageDisplayName } from '../features/problem/problem-languages'
import { createIdempotencyKey, getApiErrorMessage } from '../shared/api/http'
import PaginationBar from '../shared/components/PaginationBar.vue'
import ReasonAction from '../shared/components/ReasonAction.vue'
import VerdictBadge from '../shared/components/VerdictBadge.vue'

const POLL_INTERVAL_MS = 5000
const PAGE_SIZE_OPTIONS = [20, 50, 100] as const

const { t } = useI18n()
const auth = useAuthStore()
const allowed = computed(
  () => auth.user?.role === 'admin' && auth.user.isActive !== false,
)

const workers = ref<AdminJudgeWorker[]>([])
const workersAsOf = ref('')
const workersLoaded = ref(false)
const workersInFlight = ref(false)
const workersError = ref('')

const queueItems = ref<AdminJudgeQueueItem[]>([])
const queueTotal = ref(0)
const queueQueued = ref(0)
const queueRunning = ref(0)
const queueLoaded = ref(false)
const queueInFlight = ref(false)
const queueError = ref('')
const queueSyncedAt = ref('')

const page = ref(1)
const pageSize = ref<(typeof PAGE_SIZE_OPTIONS)[number]>(50)
const statusFilter = ref<AdminJudgeQueueStatus | ''>('')
const isPageHidden = ref(
  typeof document !== 'undefined' ? document.hidden : false,
)

const terminatingJobId = ref('')
const workerActionId = ref('')
const workerReasons = ref<Record<string, string>>({})
const workerFeedback = ref<Record<string, { kind: 'success' | 'error'; message: string }>>({})
const priorityJobId = ref('')
const priorityValues = ref<Record<string, number>>({})
const priorityReasons = ref<Record<string, string>>({})
const priorityLookupId = ref('')
const priorityLookupValue = ref(0)
const priorityLookupReason = ref('')
const runtimeFeedback = ref<{ kind: 'success' | 'error'; message: string } | null>(null)
const actionFeedback = ref<{
  kind: 'success' | 'error'
  message: string
  retryJobId?: string
} | null>(null)
const pendingRetries = ref<
  Record<string, { idempotencyKey: string; reason: string }>
>({})

let pollTimer = 0
let workersController: AbortController | null = null
let queueController: AbortController | null = null
let queueSeq = 0
let disposed = false

const pageCount = computed(() =>
  Math.max(1, Math.ceil(queueTotal.value / pageSize.value)),
)
const totalConcurrency = computed(() =>
  workers.value.reduce((sum, worker) => sum + (worker.frozen ? 0 : worker.concurrency), 0),
)
const lastSyncTime = computed(() => queueSyncedAt.value || workersAsOf.value)

function isAborted(error: unknown): boolean {
  return (
    axios.isCancel(error) ||
    (axios.isAxiosError(error) && error.code === 'ERR_CANCELED') ||
    (error instanceof DOMException && error.name === 'AbortError')
  )
}

function shortUuid(id: string): string {
  return id.slice(0, 8)
}

function formatTime(iso?: string | null): string {
  if (!iso) return '—'
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })
}

function formatDateTime(iso?: string | null): string {
  if (!iso) return '—'
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString()
}

function formatLanguage(ref: string): string {
  if (!ref || ref === 'output_only') return '—'
  const [name, version] = ref.split('/')
  if (name === 'pascal' && version === 'fpc') return 'Pascal'
  return `${languageDisplayName(name || ref)} ${version || ''}`.trim()
}

function workerUptime(worker: AdminJudgeWorker): string {
  const seconds = elapsedSecondsBetween(
    worker.startedAt,
    workersAsOf.value || undefined,
  )
  return formatCompactDuration(seconds)
}

function workerHeartbeatAge(worker: AdminJudgeWorker): string {
  const seconds = elapsedSecondsBetween(
    worker.lastSeenAt,
    workersAsOf.value || undefined,
  )
  return formatCompactDuration(seconds)
}

function progressPhaseLabel(phase?: string): string {
  return phase === 'compiling'
    ? t('adminJudge.phaseCompiling')
    : t('adminJudge.phaseJudging')
}

async function loadWorkers() {
  if (!allowed.value || disposed || workersInFlight.value) return
  workersInFlight.value = true
  const controller = new AbortController()
  workersController = controller
  try {
    const result = await judgeAdminApi.workers(controller.signal)
    if (disposed || controller.signal.aborted || workersController !== controller) return
    workers.value = result.items
    workersAsOf.value = result.asOf
    workersLoaded.value = true
    workersError.value = ''
  } catch (error) {
    if (disposed || workersController !== controller || isAborted(error)) return
    // Preserve telemetry unavailability explicitly; never display it as zero workers offline.
    workersError.value = getApiErrorMessage(error)
  } finally {
    if (workersController === controller) workersController = null
    workersInFlight.value = false
  }
}

async function setWorkerFrozen(worker: AdminJudgeWorker, reason: string) {
  if (workerActionId.value) return
  workersController?.abort()
  workerActionId.value = worker.id
  const clearedFeedback = { ...workerFeedback.value }
  delete clearedFeedback[worker.id]
  workerFeedback.value = clearedFeedback
  try {
    const result = await judgeAdminApi.freezeWorker(worker.id, !worker.frozen, reason.trim())
    const current = workers.value.find((entry) => entry.id === result.id)
    if (current) current.frozen = result.frozen
    workerReasons.value = { ...workerReasons.value, [worker.id]: '' }
    workerFeedback.value = {
      ...workerFeedback.value,
      [worker.id]: {
        kind: 'success',
        message: t(result.frozen ? 'adminJudge.workerFrozen' : 'adminJudge.workerResumed', { id: shortUuid(worker.id) }),
      },
    }
  } catch (error) {
    workerFeedback.value = { ...workerFeedback.value, [worker.id]: { kind: 'error', message: getApiErrorMessage(error) } }
  } finally {
    workerActionId.value = ''
  }
}

async function updatePriority(jobId: string, value: number, reason: string) {
  const normalizedId = jobId.trim()
  if (!normalizedId || !Number.isInteger(value) || value < -100 || value > 100 || priorityJobId.value) return
  const item = queueItems.value.find((entry) => entry.jobId === normalizedId)
  if (item?.status === 'running') {
    runtimeFeedback.value = { kind: 'error', message: t('adminJudge.runningPriorityError') }
    return
  }
  queueController?.abort()
  queueSeq += 1
  queueController = null
  queueInFlight.value = false
  priorityJobId.value = normalizedId
  runtimeFeedback.value = null
  try {
    const result = await judgeAdminApi.setPriority(normalizedId, value, reason.trim())
    const current = queueItems.value.find((entry) => entry.jobId === result.jobId)
    if (current) current.priority = result.priority
    if (priorityLookupId.value.trim() === result.jobId) priorityLookupValue.value = result.priority
    runtimeFeedback.value = {
      kind: 'success',
      message: t('adminJudge.priorityUpdated', { id: shortUuid(result.jobId), priority: result.priority }),
    }
    priorityReasons.value = { ...priorityReasons.value, [normalizedId]: '' }
    priorityLookupReason.value = ''
    await loadQueue(true)
  } catch (error) {
    const code = extractApiErrorCode(error)
    runtimeFeedback.value = {
      kind: 'error',
      message:
        code === 'judge_job_not_active'
          ? t('adminJudge.runningPriorityError')
          : getApiErrorMessage(error),
    }
  } finally {
    priorityJobId.value = ''
  }
}

async function loadQueue(force = false) {
  if (!allowed.value || disposed) return
  if (!force && queueInFlight.value) return
  if (force && queueController) {
    queueController.abort()
    queueController = null
  }
  const seq = ++queueSeq
  queueInFlight.value = true
  const controller = new AbortController()
  queueController = controller
  try {
    const result = await judgeAdminApi.queue(
      {
        page: page.value,
        pageSize: pageSize.value,
        status: statusFilter.value,
      },
      controller.signal,
    )
    if (disposed || seq !== queueSeq) return
    queueItems.value = result.items
    queueTotal.value = result.total
    queueQueued.value = result.queued
    queueRunning.value = result.running
    queueLoaded.value = true
    queueSyncedAt.value = new Date().toISOString()
    queueError.value = ''

    const maxPage = Math.max(1, Math.ceil(result.total / pageSize.value))
    if (page.value > maxPage) {
      page.value = maxPage
      queueInFlight.value = false
      queueController = null
      await loadQueue(true)
      return
    }
  } catch (error) {
    if (disposed || seq !== queueSeq || isAborted(error)) return
    queueError.value = getApiErrorMessage(error)
  } finally {
    if (queueController === controller) {
      queueController = null
      queueInFlight.value = false
    }
  }
}

function refreshAll(forceQueue = false) {
  void loadWorkers()
  void loadQueue(forceQueue)
}

function setStatusFilter(next: AdminJudgeQueueStatus | '') {
  if (statusFilter.value === next) return
  statusFilter.value = next
  page.value = 1
  void loadQueue(true)
}

function onPageSizeChange(event: Event) {
  const value = Number((event.target as HTMLSelectElement).value)
  if (!PAGE_SIZE_OPTIONS.includes(value as (typeof PAGE_SIZE_OPTIONS)[number]))
    return
  pageSize.value = value as (typeof PAGE_SIZE_OPTIONS)[number]
  page.value = 1
  void loadQueue(true)
}

function goPage(next: number) {
  page.value = Math.min(pageCount.value, Math.max(1, next))
  void loadQueue(true)
}

async function terminateJob(
  item: AdminJudgeQueueItem,
  rawReason: string,
  reusePending = false,
) {
  if (terminatingJobId.value) return
  const pending = pendingRetries.value[item.jobId]
  const reason =
    reusePending && pending
      ? pending.reason
      : rawReason.trim() || t('adminJudge.terminateReasonDefault')
  const idempotencyKey =
    pending && (reusePending || pending.reason === reason)
      ? pending.idempotencyKey
      : createIdempotencyKey()

  terminatingJobId.value = item.jobId
  actionFeedback.value = null
  try {
    await judgeAdminApi.terminate(item.jobId, reason, idempotencyKey)
    const nextRetries = { ...pendingRetries.value }
    delete nextRetries[item.jobId]
    pendingRetries.value = nextRetries
    actionFeedback.value = {
      kind: 'success',
      message: t('adminJudge.terminatedFeedback', {
        id: shortUuid(item.jobId),
      }),
    }
    await loadQueue(true)
  } catch (error) {
    const code = extractApiErrorCode(error)
    if (code === 'judge_job_not_active' || code === 'not_found') {
      const nextRetries = { ...pendingRetries.value }
      delete nextRetries[item.jobId]
      pendingRetries.value = nextRetries
      actionFeedback.value = {
        kind: 'error',
        message: getApiErrorMessage(error),
      }
      await loadQueue(true)
    } else if (isRetryableTerminateError(error)) {
      pendingRetries.value = {
        ...pendingRetries.value,
        [item.jobId]: { idempotencyKey, reason },
      }
      actionFeedback.value = {
        kind: 'error',
        message: getApiErrorMessage(error),
        retryJobId: item.jobId,
      }
    } else {
      const nextRetries = { ...pendingRetries.value }
      delete nextRetries[item.jobId]
      pendingRetries.value = nextRetries
      actionFeedback.value = {
        kind: 'error',
        message: getApiErrorMessage(error),
      }
    }
  } finally {
    terminatingJobId.value = ''
  }
}

function retryBannerJob() {
  const targetId = actionFeedback.value?.retryJobId
  if (!targetId) return
  const item = queueItems.value.find((entry) => entry.jobId === targetId)
  const pending = pendingRetries.value[targetId]
  if (!pending) return
  const stub: AdminJudgeQueueItem = item ?? {
    jobId: targetId,
    submissionId: '',
    revisionId: '',
    status: 'running',
    priority: 0,
    problemSlug: '',
    problemTitle: '',
    language: '',
    createdAt: '',
  }
  void terminateJob(stub, pending.reason, true)
}

function startPolling() {
  stopPolling()
  if (!allowed.value || disposed || isPageHidden.value) return
  pollTimer = window.setInterval(() => {
    if (!document.hidden && allowed.value) refreshAll(false)
  }, POLL_INTERVAL_MS)
}

function stopPolling() {
  if (pollTimer) {
    window.clearInterval(pollTimer)
    pollTimer = 0
  }
}

function onVisibilityChange() {
  isPageHidden.value = document.hidden
  if (document.hidden) {
    stopPolling()
  } else if (allowed.value) {
    refreshAll(false)
    startPolling()
  }
}

watch(allowed, (isOk) => {
  if (isOk) {
    if (!isPageHidden.value) {
      refreshAll(true)
      startPolling()
    }
  } else {
    stopPolling()
    workersController?.abort()
    queueController?.abort()
  }
})

onMounted(() => {
  document.addEventListener('visibilitychange', onVisibilityChange)
  if (allowed.value && !isPageHidden.value) {
    refreshAll(false)
    startPolling()
  }
})

onBeforeUnmount(() => {
  disposed = true
  stopPolling()
  document.removeEventListener('visibilitychange', onVisibilityChange)
  workersController?.abort()
  queueController?.abort()
})
</script>

<template>
  <section class="page">
    <div v-if="!allowed" class="card status-card" role="alert">
      {{ $t('adminLogs.adminOnly') }}
    </div>
    <div v-else class="admin-judge-shell">
      <div class="judge-top-bar">
        <div class="judge-kpi-grid">
          <div class="judge-kpi-card">
            <span class="judge-kpi-label">{{
              $t('adminJudge.kpiWorkers')
            }}</span>
            <strong class="judge-kpi-value" data-kpi="workers">{{
              workersError || !workersLoaded ? '—' : workers.length
            }}</strong>
          </div>
          <div class="judge-kpi-card">
            <span class="judge-kpi-label">{{
              $t('adminJudge.kpiConcurrency')
            }}</span>
            <strong class="judge-kpi-value" data-kpi="concurrency">{{
              workersError || !workersLoaded ? '—' : totalConcurrency
            }}</strong>
          </div>
          <div class="judge-kpi-card">
            <span class="judge-kpi-label">{{
              $t('adminJudge.kpiRunning')
            }}</span>
            <strong class="judge-kpi-value" data-kpi="running">{{
              queueError || !queueLoaded ? '—' : queueRunning
            }}</strong>
          </div>
          <div class="judge-kpi-card">
            <span class="judge-kpi-label">{{
              $t('adminJudge.kpiQueued')
            }}</span>
            <strong class="judge-kpi-value" data-kpi="queued">{{
              queueError || !queueLoaded ? '—' : queueQueued
            }}</strong>
          </div>
        </div>

        <div class="judge-sync-controls">
          <span v-if="isPageHidden" class="judge-hidden-pill">{{
            $t('adminJudge.pausedHidden')
          }}</span>
          <span v-else-if="lastSyncTime" class="muted judge-sync-time">{{
            $t('adminJudge.lastUpdated', { time: formatTime(lastSyncTime) })
          }}</span>
          <button
            class="secondary"
            type="button"
            :disabled="workersInFlight && queueInFlight"
            @click="refreshAll(true)"
          >
            {{ $t('adminJudge.refresh') }}
          </button>
        </div>
      </div>

      <section
        class="judge-section card"
        aria-labelledby="admin-judge-workers-title"
      >
        <header class="judge-section-head">
          <h2 id="admin-judge-workers-title">
            {{ $t('adminJudge.workersHeading') }}
          </h2>
          <span v-if="workersAsOf && !workersError" class="muted judge-meta">{{
            $t('adminJudge.workersSnapshot', { time: formatTime(workersAsOf) })
          }}</span>
        </header>

        <p
          v-if="workersError"
          class="judge-banner is-error"
          role="alert"
        >
          {{ workersError }}
        </p>

        <p
          v-if="!workersError && workersLoaded && workers.length === 0"
          class="empty-state"
        >
          {{ $t('adminJudge.noWorkers') }}
        </p>

        <div v-else-if="workers.length > 0" class="judge-table-scroll" tabindex="0">
          <table class="judge-table">
            <thead>
              <tr>
                <th>{{ $t('adminJudge.workerCols.worker') }}</th>
                <th>{{ $t('adminJudge.workerCols.sandbox') }}</th>
                <th>{{ $t('adminJudge.workerCols.cpus') }}</th>
                <th>{{ $t('adminJudge.workerCols.memory') }}</th>
                <th>{{ $t('adminJudge.workerCols.started') }}</th>
                <th>{{ $t('adminJudge.workerCols.heartbeat') }}</th>
                <th>{{ $t('adminJudge.workerCols.runtime') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="worker in workers" :key="worker.id">
                <td>
                  <div class="cell-stack">
                    <strong>{{ worker.hostname }}</strong>
                    <span class="muted cell-sub">
                      {{ worker.consumer }} ·
                      <span class="mono" :title="worker.id">{{
                        shortUuid(worker.id)
                      }}</span>
                    </span>
                  </div>
                </td>
                <td>
                  <span class="judge-pill mono">{{ worker.sandbox }}</span>
                </td>
                <td>
                  <div class="cell-stack">
                    <span class="cell-primary-line">
                      <strong>{{
                        $t('adminJudge.concurrencySlots', {
                          n: worker.concurrency,
                        })
                      }}</strong>
                      <span class="mono muted">
                        CPU {{ formatCpuList(worker.cpus) }}
                      </span>
                    </span>
                    <span class="muted cell-sub">
                      {{
                        $t('adminJudge.logicalCores', {
                          n: worker.logicalCpuCount,
                        })
                      }}<template v-if="worker.cpuModel">
                        · {{ worker.cpuModel }}</template
                      >
                    </span>
                  </div>
                </td>
                <td>
                  <div class="cell-stack">
                    <span class="mono">{{
                      $t('adminJudge.jobMem', {
                        size: formatBytes(worker.jobMemoryLimitBytes),
                      })
                    }}</span>
                    <span
                      v-if="
                        worker.workerMemoryLimitBytes ||
                        worker.hostMemoryBytes
                      "
                      class="muted cell-sub mono"
                    >
                      <template v-if="worker.workerMemoryLimitBytes">{{
                        $t('adminJudge.workerCgroupMem', {
                          size: formatBytes(worker.workerMemoryLimitBytes),
                        })
                      }}</template>
                      <template
                        v-if="
                          worker.workerMemoryLimitBytes &&
                          worker.hostMemoryBytes
                        "
                      >
                        ·
                      </template>
                      <template v-if="worker.hostMemoryBytes">{{
                        $t('adminJudge.hostMem', {
                          size: formatBytes(worker.hostMemoryBytes),
                        })
                      }}</template>
                    </span>
                  </div>
                </td>
                <td>
                  <div class="cell-stack">
                    <time :title="formatDateTime(worker.startedAt)">{{
                      formatTime(worker.startedAt)
                    }}</time>
                    <span class="muted cell-sub">{{
                      $t('adminJudge.uptime', {
                        duration: workerUptime(worker),
                      })
                    }}</span>
                  </div>
                </td>
                <td>
                  <div class="cell-stack">
                    <span class="heartbeat-age">{{
                      $t('adminJudge.heartbeatAge', {
                        age: workerHeartbeatAge(worker),
                      })
                    }}</span>
                    <time
                      class="muted cell-sub"
                      :title="formatDateTime(worker.lastSeenAt)"
                      >{{ formatTime(worker.lastSeenAt) }}</time
                    >
                  </div>
                </td>
                <td>
                  <div class="cell-stack runtime-cell">
                    <span class="judge-pill" :class="worker.frozen ? 'is-frozen' : 'is-running'">
                      {{ $t(worker.frozen ? 'adminJudge.workerFrozenState' : 'adminJudge.workerRunningState') }}
                    </span>
                    <form class="compact-action-form" @submit.prevent="setWorkerFrozen(worker, workerReasons[worker.id] || '')">
                      <input :id="`worker-reason-${worker.id}`" v-model="workerReasons[worker.id]" type="text" maxlength="2048" :aria-label="$t('adminJudge.reasonLabel')" :placeholder="$t('adminJudge.reasonLabel')" required />
                      <button type="submit" class="small-button secondary" :disabled="workerActionId !== ''">
                        {{ $t(worker.frozen ? 'adminJudge.resumeWorker' : 'adminJudge.freezeWorker') }}
                      </button>
                    </form>
                    <span v-if="workerFeedback[worker.id]" class="cell-sub" :class="workerFeedback[worker.id]?.kind === 'error' ? 'is-feedback-error' : 'is-feedback-success'" :role="workerFeedback[worker.id]?.kind === 'error' ? 'alert' : 'status'">
                      {{ workerFeedback[worker.id]?.message }}
                    </span>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section
        class="judge-section card"
        aria-labelledby="admin-judge-queue-title"
      >
        <header class="judge-section-head judge-queue-head">
          <h2 id="admin-judge-queue-title">
            {{ $t('adminJudge.queueHeading') }}
          </h2>
          <div class="judge-queue-controls">
            <div class="judge-filter-group" role="group">
              <button
                type="button"
                class="judge-filter-btn"
                :class="{ 'is-active': statusFilter === '' }"
                :aria-pressed="statusFilter === ''"
                @click="setStatusFilter('')"
              >
                {{ $t('adminJudge.filterAll') }}
                <span class="filter-count">{{
                  queueError || !queueLoaded ? '—' : queueRunning + queueQueued
                }}</span>
              </button>
              <button
                type="button"
                class="judge-filter-btn"
                :class="{ 'is-active': statusFilter === 'running' }"
                :aria-pressed="statusFilter === 'running'"
                @click="setStatusFilter('running')"
              >
                {{ $t('adminJudge.filterRunning') }}
                <span class="filter-count">{{
                  queueError || !queueLoaded ? '—' : queueRunning
                }}</span>
              </button>
              <button
                type="button"
                class="judge-filter-btn"
                :class="{ 'is-active': statusFilter === 'queued' }"
                :aria-pressed="statusFilter === 'queued'"
                @click="setStatusFilter('queued')"
              >
                {{ $t('adminJudge.filterQueued') }}
                <span class="filter-count">{{
                  queueError || !queueLoaded ? '—' : queueQueued
                }}</span>
              </button>
            </div>
            <label class="judge-pagesize-label">
              <span class="muted">{{ $t('adminJudge.pageSizeLabel') }}</span>
              <select
                :value="pageSize"
                :aria-label="$t('adminJudge.pageSizeLabel')"
                @change="onPageSizeChange"
              >
                <option
                  v-for="size in PAGE_SIZE_OPTIONS"
                  :key="size"
                  :value="size"
                >
                  {{ size }}
                </option>
              </select>
            </label>
          </div>
        </header>

        <div v-if="runtimeFeedback" class="judge-banner" :class="runtimeFeedback.kind === 'error' ? 'is-error' : 'is-success'" :role="runtimeFeedback.kind === 'error' ? 'alert' : 'status'">
          {{ runtimeFeedback.message }}
        </div>

        <form class="priority-lookup" @submit.prevent="updatePriority(priorityLookupId, priorityLookupValue, priorityLookupReason)">
          <label class="priority-lookup-title" for="priority-lookup-id">{{ $t('adminJudge.priorityById') }}</label>
          <input id="priority-lookup-id" v-model="priorityLookupId" class="priority-id-input" type="text" maxlength="128" :placeholder="$t('adminJudge.jobIdPlaceholder')" required />
          <label class="sr-only" for="priority-lookup-value">{{ $t('adminJudge.priorityLabel') }}</label>
          <input id="priority-lookup-value" v-model.number="priorityLookupValue" type="number" min="-100" max="100" step="1" required />
          <label class="sr-only" for="priority-lookup-reason">{{ $t('adminJudge.reasonLabel') }}</label>
          <input id="priority-lookup-reason" v-model="priorityLookupReason" class="priority-reason-input" type="text" maxlength="2048" :placeholder="$t('adminJudge.reasonLabel')" required />
          <button type="submit" class="small-button secondary" :disabled="!!priorityJobId">{{ $t('adminJudge.setPriority') }}</button>
        </form>

        <div
          v-if="actionFeedback"
          class="judge-banner"
          :class="actionFeedback.kind === 'error' ? 'is-error' : 'is-success'"
          :role="actionFeedback.kind === 'error' ? 'alert' : 'status'"
        >
          <span>{{ actionFeedback.message }}</span>
          <button
            v-if="
              actionFeedback.retryJobId &&
              pendingRetries[actionFeedback.retryJobId]
            "
            type="button"
            class="small-button secondary"
            :disabled="terminatingJobId !== ''"
            @click="retryBannerJob"
          >
            {{ $t('adminJudge.retryTerminate') }}
          </button>
        </div>

        <p v-if="queueError" class="judge-banner is-error" role="alert">
          {{ queueError }}
        </p>

        <p
          v-else-if="queueLoaded && queueItems.length === 0"
          class="empty-state"
        >
          {{ $t('adminJudge.noJobs') }}
        </p>

        <div v-else-if="queueItems.length > 0" class="judge-table-scroll" tabindex="0">
          <table class="judge-table judge-queue-table">
            <thead>
              <tr>
                <th>{{ $t('adminJudge.queueCols.status') }}</th>
                <th>{{ $t('adminJudge.queueCols.job') }}</th>
                <th>{{ $t('adminJudge.queueCols.problem') }}</th>
                <th>{{ $t('adminJudge.queueCols.language') }}</th>
                <th>{{ $t('adminJudge.queueCols.timing') }}</th>
                <th class="col-actions">
                  {{ $t('adminJudge.queueCols.actions') }}
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="item in queueItems"
                :key="item.jobId"
                :data-job-id="item.jobId"
              >
                <td>
                  <div class="cell-stack">
                    <VerdictBadge
                      size="sm"
                      :status="item.status"
                      :verdict="item.status"
                    />
                    <span
                      v-if="item.progress"
                      class="queue-progress muted"
                    >
                      {{ progressPhaseLabel(item.progress.phase) }}
                      <template
                        v-if="
                          typeof item.progress.completed === 'number' &&
                          typeof item.progress.total === 'number'
                        "
                      >
                        <span class="mono"
                          >{{ item.progress.completed }}/{{
                            item.progress.total
                          }}</span
                        >
                      </template>
                    </span>
                  </div>
                </td>
                <td>
                  <div class="cell-stack">
                    <span class="cell-primary-line">
                      <RouterLink
                        class="mono judge-link"
                        :to="`/submissions/${encodeURIComponent(item.submissionId)}`"
                      >
                        #{{ shortUuid(item.submissionId) }}
                      </RouterLink>
                      <RouterLink
                        v-if="item.batchId"
                        class="judge-context-tag"
                        :to="`/admin/submissions/batches/${encodeURIComponent(item.batchId)}`"
                      >
                        {{ $t('adminJudge.batchBadge') }}
                      </RouterLink>
                      <RouterLink
                        v-if="item.contestId"
                        class="judge-context-tag"
                        :to="`/contests/${encodeURIComponent(item.contestId)}`"
                      >
                        {{ $t('adminJudge.contestBadge') }}
                      </RouterLink>
                    </span>
                    <span class="muted cell-sub mono" :title="item.jobId">
                      job {{ shortUuid(item.jobId) }} · rev
                      {{ shortUuid(item.revisionId) }}
                    </span>
                  </div>
                </td>
                <td>
                  <RouterLink
                    v-if="item.problemSlug"
                    class="judge-link cell-stack"
                    :to="`/problems/${encodeURIComponent(item.problemSlug)}`"
                  >
                    <strong class="problem-title-line">{{
                      item.problemTitle || item.problemSlug
                    }}</strong>
                    <span class="muted cell-sub mono">{{
                      item.problemSlug
                    }}</span>
                  </RouterLink>
                  <span v-else class="muted">—</span>
                </td>
                <td>
                  <span>{{ formatLanguage(item.language) }}</span>
                </td>
                <td>
                  <div class="cell-stack">
                    <time :title="formatDateTime(item.createdAt)">{{
                      formatTime(item.createdAt)
                    }}</time>
                    <span
                      v-if="item.publishedAt"
                      class="muted cell-sub"
                      :title="formatDateTime(item.publishedAt)"
                    >
                      {{
                        $t('adminJudge.dispatchedAt', {
                          time: formatTime(item.publishedAt),
                        })
                      }}
                    </span>
                    <span v-else class="judge-pending-dispatch">{{
                      $t('adminJudge.pendingDispatch')
                    }}</span>
                  </div>
                </td>
                <td class="col-actions">
                  <div class="queue-action-cell">
                    <form v-if="item.status === 'queued'" class="priority-row-form" @submit.prevent="updatePriority(item.jobId, priorityValues[item.jobId] ?? item.priority, priorityReasons[item.jobId] || '')">
                      <input :id="`priority-${item.jobId}`" :value="priorityValues[item.jobId] ?? item.priority" type="number" min="-100" max="100" step="1" :aria-label="$t('adminJudge.priorityLabel')" @input="priorityValues[item.jobId] = Number(($event.target as HTMLInputElement).value)" required />
                      <input :value="priorityReasons[item.jobId] ?? $t('adminJudge.priorityReasonDefault')" class="priority-reason-input" type="text" maxlength="2048" :aria-label="$t('adminJudge.reasonLabel')" :placeholder="$t('adminJudge.reasonLabel')" @input="priorityReasons[item.jobId] = ($event.target as HTMLInputElement).value" required />
                      <button type="submit" class="small-button secondary" :disabled="!!priorityJobId">{{ $t('adminJudge.setPriority') }}</button>
                    </form>
                    <button
                      v-if="pendingRetries[item.jobId]"
                      type="button"
                      class="small-button secondary"
                      :disabled="terminatingJobId !== ''"
                      @click="
                        terminateJob(
                          item,
                          pendingRetries[item.jobId]!.reason,
                          true,
                        )
                      "
                    >
                      {{ $t('adminJudge.retryTerminate') }}
                    </button>
                    <ReasonAction
                      :action-label="$t('adminJudge.terminateAction')"
                      :auto-reason="$t('adminJudge.terminateReasonDefault')"
                      button-class="small-button danger"
                      :disabled="terminatingJobId !== ''"
                      @run="(reason) => terminateJob(item, reason)"
                    />
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <PaginationBar
          :page="page"
          :pages="pageCount"
          :total="queueTotal"
          @update:page="goPage"
        />
      </section>
    </div>
  </section>
</template>

<style scoped>
.admin-judge-shell {
  display: grid;
  gap: 16px;
  min-width: 0;
  color: var(--text);
}

.judge-top-bar {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px;
}

.judge-kpi-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(112px, 1fr));
  gap: 10px;
  flex: 1 1 460px;
}

.judge-kpi-card {
  display: grid;
  gap: 4px;
  padding: 10px 14px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface-muted);
}

.judge-kpi-label {
  font-size: 0.78rem;
  color: var(--muted);
}

.judge-kpi-value {
  font-size: 1.3rem;
  line-height: 1.2;
  font-variant-numeric: tabular-nums;
}

.judge-sync-controls {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-left: auto;
}

.judge-sync-time,
.judge-meta {
  font-size: 0.82rem;
  font-variant-numeric: tabular-nums;
}

.judge-hidden-pill {
  padding: 3px 9px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--primary) 12%, transparent);
  color: var(--primary);
  font-size: 0.78rem;
  font-weight: 600;
}

.judge-section {
  display: grid;
  gap: 12px;
  min-width: 0;
  padding: 16px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface);
}

.judge-section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px;
}

.judge-section-head h2 {
  margin: 0;
  font-size: 1rem;
}

.judge-queue-controls {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
}

.judge-filter-group {
  display: inline-flex;
  align-items: center;
  border: 1px solid var(--border);
  border-radius: 6px;
  overflow: hidden;
  background: var(--surface-muted);
}

.judge-filter-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 11px;
  border: 0;
  border-right: 1px solid var(--border);
  background: transparent;
  color: var(--muted);
  font: inherit;
  font-size: 0.84rem;
  font-weight: 600;
  cursor: pointer;
}

.judge-filter-btn:last-child {
  border-right: 0;
}

.judge-filter-btn:hover {
  color: var(--text);
}

.judge-filter-btn.is-active {
  background: var(--surface);
  color: var(--primary);
}

.filter-count {
  font-variant-numeric: tabular-nums;
  font-size: 0.78rem;
}

.judge-pagesize-label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
  white-space: nowrap;
  font-size: 0.84rem;
}

.judge-pagesize-label select {
  padding: 4px 8px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--surface);
  color: var(--text);
  font: inherit;
}

.judge-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px;
  margin: 0;
  padding: 9px 12px;
  border: 1px solid var(--border);
  border-radius: 6px;
  font-size: 0.87rem;
}

.judge-banner.is-error {
  border-color: color-mix(in srgb, var(--danger) 40%, var(--border));
  background: color-mix(in srgb, var(--danger) 10%, var(--surface));
  color: light-dark(#b91c1c, #fca5a5);
}

.judge-banner.is-success {
  border-color: color-mix(in srgb, #16a34a 40%, var(--border));
  background: color-mix(in srgb, #16a34a 10%, var(--surface));
  color: light-dark(#15803d, #86efac);
}

.judge-table-scroll {
  min-width: 0;
  max-width: 100%;
  overflow-x: auto;
  border: 1px solid var(--border);
  border-radius: 6px;
  overscroll-behavior-inline: contain;
}

.judge-table {
  width: max-content;
  min-width: 100%;
  border-collapse: collapse;
  font-size: 0.85rem;
}

.judge-section {
  min-width: 0;
}

.judge-table th,
.judge-table td {
  padding: 9px 12px;
  border-bottom: 1px solid var(--border);
  text-align: left;
  vertical-align: middle;
  white-space: nowrap;
}

.judge-table thead th {
  color: var(--muted);
  font-weight: 600;
  background: var(--surface-muted);
}

.judge-table tbody tr:last-child td {
  border-bottom: 0;
}

.judge-table .col-actions {
  text-align: right;
}

.cell-stack {
  display: grid;
  gap: 2px;
}

.cell-primary-line {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.cell-sub {
  font-size: 0.77rem;
  font-variant-numeric: tabular-nums;
}

.judge-pill,
.judge-context-tag {
  display: inline-flex;
  align-items: center;
  padding: 2px 7px;
  border: 1px solid var(--border);
  border-radius: 999px;
  background: var(--surface-muted);
  font-size: 0.74rem;
  color: var(--text);
  text-decoration: none;
}

.judge-pill.is-running {
  color: light-dark(#15803d, #86efac);
}

.judge-pill.is-frozen {
  color: light-dark(#b45309, #fbbf24);
}

.runtime-cell {
  min-width: 190px;
}

.compact-action-form,
.priority-row-form,
.priority-lookup {
  display: flex;
  align-items: center;
  gap: 6px;
}

.compact-action-form input,
.priority-row-form input,
.priority-lookup input {
  min-width: 0;
  width: 76px;
  padding: 5px 7px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--surface);
  color: var(--text);
  font: inherit;
  font-size: 0.78rem;
}

.compact-action-form input,
.priority-reason-input {
  width: 150px !important;
}

.priority-lookup {
  flex-wrap: wrap;
  width: 100%;
  box-sizing: border-box;
  padding: 9px 10px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface-muted);
}

.priority-lookup-title {
  font-size: 0.82rem;
  font-weight: 600;
}

.priority-id-input {
  flex: 1 1 220px;
  width: min(290px, 100%) !important;
  font-family: var(--font-mono, monospace) !important;
}

.is-feedback-error {
  color: light-dark(#b91c1c, #fca5a5);
}

.is-feedback-success {
  color: light-dark(#15803d, #86efac);
}

.priority-row-form {
  margin-right: 4px;
}

.judge-context-tag:hover {
  border-color: var(--primary);
  color: var(--primary);
}

.judge-link {
  color: var(--primary);
  text-decoration: none;
}

.judge-link:hover {
  text-decoration: underline;
}

.problem-title-line {
  max-width: 240px;
  overflow: hidden;
  text-overflow: ellipsis;
}

.queue-progress {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 0.77rem;
}

.heartbeat-age {
  font-variant-numeric: tabular-nums;
  font-weight: 600;
}

.judge-pending-dispatch {
  font-size: 0.77rem;
  color: light-dark(#b45309, #fbbf24);
}

.queue-action-cell {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
}

.empty-state {
  margin: 0;
  padding: 18px 12px;
  text-align: center;
  color: var(--muted);
  font-size: 0.9rem;
}

@media (max-width: 720px) {
  .judge-kpi-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    flex-basis: 100%;
  }
  .judge-sync-controls {
    width: 100%;
    justify-content: space-between;
  }
  .judge-section {
    padding: 12px;
  }
}
</style>
