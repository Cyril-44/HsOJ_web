<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { contestApi } from '../api'
import type { ContestBatch, ContestBatchLog } from '../types'
import { useAuthStore } from '../../auth/stores/auth'
import FileUploadField, {
  type UnifiedUploadRequest,
} from '../../file/FileUploadField.vue'
import { uploadAccountKey, uploadQueue } from '../../file/upload-jobs'
import {
  createUploadId,
  toUploadJobProgress,
} from '../../file/upload-stream'
import { getApiErrorMessage } from '../../../shared/api/http'
import { notify } from '../../../shared/notifications/notifications'

const props = defineProps<{ contestId: string; active: boolean }>()
const emit = defineEmits<{ viewStatistics: [batchId: string] }>()
const { t } = useI18n()
const auth = useAuthStore()
const maxArchiveBytes = 32 * 1024 * 1024
const logLimit = 500
const batches = ref<ContestBatch[]>([])
const selectedId = ref('')
const batch = ref<ContestBatch | null>(null)
const logPanel = ref<HTMLElement | null>(null)
const loadingList = ref(true)
const hasLoadedList = ref(false)
const loadingBatch = ref(false)
const uploading = ref(false)
const error = ref('')
const errorKind = ref<'load' | 'upload'>('load')
let listEpoch = 0
let selectionEpoch = 0
let request: AbortController | null = null
let pollTimer = 0
let stickToBottom = true
let polling = false
let pollingBlocked = false
let disposed = false

const progress = computed(() => {
  const current = batch.value
  if (!current) return 0
  const total = current.totalSolutions
  return total > 0
    ? Math.round(((total - current.remainingSolutions) / total) * 100)
    : current.status === 'done'
      ? 100
      : 0
})
const orderedBatches = computed(() => batches.value)

function normalizeLogs(
  existing: ContestBatchLog[],
  incoming: ContestBatchLog[],
) {
  const byCursor = new Map(existing.map((item) => [item.cursor, item]))
  for (const item of incoming) byCursor.set(item.cursor, item)
  return [...byCursor.values()]
    .sort((a, b) => a.cursor - b.cursor)
    .slice(-logLimit)
}

function syncFrom(value: ContestBatch, epoch: number) {
  if (epoch !== selectionEpoch || value.contestId !== props.contestId) return
  const panel = logPanel.value
  stickToBottom =
    !panel || panel.scrollHeight - panel.scrollTop - panel.clientHeight < 72
  const previousLogs = batch.value?.id === value.id ? batch.value.logs : []
  batch.value = {
    ...value,
    logs: normalizeLogs(previousLogs, value.logs ?? []),
  }
  void nextTick(() => {
    if (stickToBottom && logPanel.value)
      logPanel.value.scrollTop = logPanel.value.scrollHeight
  })
}

async function loadList(preferredId?: string) {
  const epoch = ++listEpoch
  loadingList.value = true
  error.value = ''
  try {
    const result = await contestApi.batchTests(props.contestId)
    if (epoch !== listEpoch) return
    batches.value = result.items
    hasLoadedList.value = true
    const target =
      preferredId && result.items.some((item) => item.id === preferredId)
        ? preferredId
        : result.items.some((item) => item.id === selectedId.value)
          ? selectedId.value
          : (result.items[0]?.id ?? '')
    if (target !== selectedId.value) selectedId.value = target
    else if (target) await loadBatch(target)
    else batch.value = null
  } catch (cause) {
    if (epoch === listEpoch) {
      errorKind.value = 'load'
      error.value = getApiErrorMessage(cause)
    }
  } finally {
    if (epoch === listEpoch) loadingList.value = false
  }
}

async function loadBatch(batchId: string) {
  const epoch = ++selectionEpoch
  if (batch.value?.id !== batchId) batch.value = null
  pollingBlocked = false
  request?.abort()
  request = new AbortController()
  loadingBatch.value = true
  error.value = ''
  try {
    const value = await contestApi.batchTest(
      props.contestId,
      batchId,
      0,
      request.signal,
    )
    syncFrom(value, epoch)
  } catch (cause) {
    if (!request?.signal.aborted && epoch === selectionEpoch) {
      errorKind.value = 'load'
      error.value = getApiErrorMessage(cause)
    }
  } finally {
    if (epoch === selectionEpoch) loadingBatch.value = false
  }
}

async function poll() {
  const current = batch.value
  if (
    !current ||
    !props.active ||
    document.hidden ||
    loadingBatch.value ||
    loadingList.value ||
    polling ||
    pollingBlocked
  )
    return
  if (current.status === 'done' && !current.hasMore) return
  polling = true
  const epoch = selectionEpoch
  request?.abort()
  const controller = new AbortController()
  request = controller
  try {
    const value = await contestApi.batchTest(
      props.contestId,
      current.id,
      current.nextCursor,
      controller.signal,
    )
    error.value = ''
    syncFrom(value, epoch)
    const index = batches.value.findIndex((item) => item.id === value.id)
    if (index >= 0)
      batches.value[index] = { ...batches.value[index]!, ...value, logs: [] }
  } catch (cause) {
    const status =
      typeof cause === 'object' && cause !== null && 'response' in cause
        ? ((cause as { response?: { status?: number } }).response?.status ?? 0)
        : 0
    if ([401, 403, 404].includes(status)) pollingBlocked = true
    if (!controller.signal.aborted && epoch === selectionEpoch) {
      errorKind.value = 'load'
      error.value = getApiErrorMessage(cause)
    }
  } finally {
    polling = false
  }
}

function onVisibilityChange() {
  if (!document.hidden) void poll()
}

function enqueueBatchUpload(request: UnifiedUploadRequest): boolean {
  if (uploading.value) return false
  if (!uploadQueue.canEnqueue()) {
    notify(t('uploadQueue.capacity'), 'error')
    return false
  }
  error.value = ''
  const contestId = props.contestId
  const uploadId = createUploadId()
  if (request.kind === 'files') {
    const file = request.files[0]
    if (!file) return false
    if (!file.name.toLowerCase().endsWith('.zip')) {
      errorKind.value = 'upload'
      error.value = 'contest.batch.zipOnly'
      notify(t('contest.batch.zipOnly'), 'error')
      return false
    }
    if (file.size <= 0 || file.size > maxArchiveBytes) {
      errorKind.value = 'upload'
      error.value =
        file.size > maxArchiveBytes
          ? 'contest.batch.tooLarge'
          : 'contest.batch.emptyFile'
      notify(t(error.value), 'error')
      return false
    }
    return uploadQueue.enqueue({
      id: uploadId,
      label: `${t('contest.batch.title')} · ${file.name}`,
      fileNames: [file.name],
      account: uploadAccountKey(auth.user?.id),
      run: async (progress, signal) => {
        uploading.value = true
        try {
          const created = await contestApi.createBatchTestQueued(
            contestId,
            { kind: 'file', file },
            {
              uploadId,
              signal,
              onProgress: (event) => progress(toUploadJobProgress(event)),
            },
          )
          if (disposed || contestId !== props.contestId) return
          await loadList(created.id)
          notify(t('contest.batch.queued'), 'success')
        } catch (cause) {
          if (!disposed && contestId === props.contestId) {
            errorKind.value = 'upload'
            error.value = getApiErrorMessage(cause)
          }
          throw cause
        } finally {
          if (!disposed && contestId === props.contestId) uploading.value = false
        }
      },
    })
  }
  const url = request.urls[0]
  if (!url) return false
  return uploadQueue.enqueue({
    id: uploadId,
    label: `${t('contest.batch.title')} · ${url}`,
    account: uploadAccountKey(auth.user?.id),
    run: async (progress, signal) => {
      uploading.value = true
      try {
        const created = await contestApi.createBatchTestQueued(
          contestId,
          { kind: 'link', url },
          {
            uploadId,
            signal,
            onProgress: (event) => progress(toUploadJobProgress(event)),
          },
        )
        if (disposed || contestId !== props.contestId) return
        await loadList(created.id)
        notify(t('contest.batch.queued'), 'success')
      } catch (cause) {
        if (!disposed && contestId === props.contestId) {
          errorKind.value = 'upload'
          error.value = getApiErrorMessage(cause)
        }
        throw cause
      } finally {
        if (!disposed && contestId === props.contestId) uploading.value = false
      }
    },
  })
}

watch(selectedId, (value, previous) => {
  if (value && value !== previous) {
    pollingBlocked = false
    void loadBatch(value)
  } else if (!value) batch.value = null
})
watch(
  () => props.active,
  (active) => {
    if (!active) {
      request?.abort()
      selectionEpoch++
      loadingBatch.value = false
      return
    }
    if (selectedId.value) void loadBatch(selectedId.value)
    else if (!hasLoadedList.value) void loadList()
  },
)
watch(
  () => props.contestId,
  () => {
    listEpoch++
    selectionEpoch++
    request?.abort()
    selectedId.value = ''
    batch.value = null
    batches.value = []
    void loadList()
  },
)
onMounted(() => {
  disposed = false
  if (props.active) void loadList()
  pollTimer = window.setInterval(() => void poll(), 1000)
  document.addEventListener('visibilitychange', onVisibilityChange)
})
onUnmounted(() => {
  disposed = true
  window.clearInterval(pollTimer)
  document.removeEventListener('visibilitychange', onVisibilityChange)
  listEpoch++
  selectionEpoch++
  request?.abort()
})
</script>

<template>
  <section class="batch-tests" :aria-label="$t('contest.batch.title')">
    <header class="batch-toolbar">
      <div class="batch-upload">
        <FileUploadField
          upload-menu
          target="local"
          accept=".zip,application/zip"
          :multiple="false"
          :max-bytes="maxArchiveBytes"
          :disabled="uploading"
          :button-label="$t('contest.batch.uploadZip')"
          :enqueue-upload="enqueueBatchUpload"
        />
      </div>
      <label class="batch-picker">
        <span>{{ $t('contest.batch.runs') }}</span>
        <select
          v-model="selectedId"
          :disabled="loadingList || orderedBatches.length === 0"
        >
          <option
            v-for="item in orderedBatches"
            :key="item.id"
            :value="item.id"
          >
            {{ new Date(item.createdAt).toLocaleString() }} ·
            {{ $t(`contest.batch.status.${item.status}`) }}
          </option>
        </select>
      </label>
    </header>

    <p v-if="error" class="batch-error" role="alert">
      {{ error.startsWith('contest.batch.') ? $t(error) : error }}
      <button
        v-if="errorKind === 'load'"
        type="button"
        class="text-button"
        @click="selectedId ? loadBatch(selectedId) : loadList()"
      >
        {{ $t('common.retry') }}
      </button>
      <button
        v-else
        type="button"
        class="text-button"
        @click="error = ''"
      >
        {{ $t('common.close') }}
      </button>
    </p>

    <div v-if="batch" class="batch-run" :aria-busy="loadingBatch">
      <div class="batch-progress-card">
        <div class="batch-counts">
          <div>
            <strong>{{ batch.remainingContestants }}</strong><span
              >{{ $t('contest.batch.contestantsRemaining') }} /
              {{ batch.totalContestants }}</span
            >
          </div>
          <div>
            <strong>{{ batch.remainingProblems }}</strong><span
              >{{ $t('contest.batch.problemsRemaining') }} /
              {{ batch.totalProblems }}</span
            >
          </div>
          <div>
            <strong>{{ batch.remainingSolutions }}</strong><span
              >{{ $t('contest.batch.solutionsRemaining') }} /
              {{ batch.totalSolutions }}</span
            >
          </div>
          <span class="run-status" :class="`is-${batch.status}`">{{
            $t(`contest.batch.status.${batch.status}`)
          }}</span>
          <button
            type="button"
            class="secondary batch-stats-btn"
            @click="emit('viewStatistics', batch.id)"
          >
            {{ $t('contest.batch.viewStatistics') }}
          </button>
        </div>
        <div
          class="progress-track"
          role="progressbar"
          :aria-valuenow="progress"
          aria-valuemin="0"
          aria-valuemax="100"
          :aria-label="$t('contest.batch.progress')"
        >
          <span :style="{ width: `${progress}%` }" />
        </div>
      </div>

      <div class="batch-log-heading">
        <h2>{{ $t('contest.batch.completed') }}</h2>
        <span>{{ batch.logs.length }}</span>
      </div>
      <div
        ref="logPanel"
        class="batch-log"
        role="log"
        tabindex="0"
        :aria-label="$t('contest.batch.completed')"
        aria-live="polite"
        @scroll="
          stickToBottom = logPanel
            ? logPanel.scrollHeight -
                logPanel.scrollTop -
                logPanel.clientHeight <
              72
            : true
        "
      >
        <p v-if="batch.logs.length === 0" class="empty-state">
          {{
            loadingBatch
              ? $t('contest.batch.loading')
              : $t('contest.batch.noLogs')
          }}
        </p>
        <div
          v-for="item in batch.logs"
          :key="item.cursor"
          class="batch-log-row"
        >
          <time>{{ new Date(item.finishedAt).toLocaleTimeString() }}</time>
          <strong class="contestant-name">{{ item.contestant }}</strong>
          <span class="batch-label">{{ item.label }}</span>
          <span
            class="batch-verdict"
            :class="`verdict-${item.verdict.toLowerCase().replace(/[^a-z0-9_-]/g, '-')}`"
            >{{ item.verdict }}</span
          >
          <span class="batch-score"
            >{{ item.score }} / {{ item.maxScore }}</span
          >
        </div>
      </div>
    </div>
    <p v-else-if="loadingList || loadingBatch" class="empty-state">
      {{ $t('contest.batch.loading') }}
    </p>
    <p v-else class="empty-state">{{ $t('contest.batch.noRuns') }}</p>
  </section>
</template>

<style scoped>
.batch-tests {
  display: grid;
  gap: 16px;
  min-width: 0;
}
.batch-toolbar {
  display: flex;
  align-items: end;
  justify-content: space-between;
  gap: 14px;
  flex-wrap: wrap;
}
.batch-upload {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  min-width: 0;
}
.selected-file {
  max-width: min(38vw, 360px);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--muted);
  font-size: 0.88rem;
}
.batch-picker {
  display: grid;
  gap: 4px;
  min-width: min(100%, 260px);
  color: var(--muted);
  font-size: 0.8rem;
}
.batch-picker select {
  min-width: 230px;
  max-width: 100%;
}
.upload-progress {
  width: 100%;
  height: 5px;
  accent-color: var(--primary);
}
.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}
.batch-error {
  margin: 0;
  color: var(--danger, #dc2626);
  font-size: 0.9rem;
}
.text-button {
  margin-left: 8px;
  border: 0;
  background: transparent;
  color: var(--primary);
  cursor: pointer;
}
.batch-progress-card {
  display: grid;
  gap: 10px;
  padding: 12px 14px;
  border: 1px solid var(--border);
  border-radius: 7px;
  background: color-mix(in srgb, var(--surface) 94%, var(--primary));
}
.batch-counts {
  display: flex;
  align-items: center;
  gap: 22px;
  flex-wrap: wrap;
}
.batch-counts > div {
  display: flex;
  align-items: baseline;
  gap: 7px;
}
.batch-counts strong {
  font-size: 1rem;
  font-variant-numeric: tabular-nums;
}
.batch-counts span {
  color: var(--muted);
  font-size: 0.82rem;
}
.run-status {
  margin-left: auto;
  padding: 3px 8px;
  border-radius: 4px;
  background: var(--surface);
  font-size: 0.78rem !important;
}
.run-status.is-running {
  color: var(--primary);
}
.run-status.is-done {
  color: #15803d;
}
.batch-stats-btn {
  padding: 4px 10px;
  font-size: 0.82rem;
}
.progress-track {
  height: 5px;
  overflow: hidden;
  border-radius: 9px;
  background: color-mix(in srgb, var(--muted) 18%, transparent);
}
.progress-track span {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--primary);
  transition: width 0.25s ease;
}
.batch-log-heading {
  display: flex;
  align-items: center;
  gap: 8px;
}
.batch-log-heading h2 {
  margin: 0;
  font-size: 1rem;
}
.batch-log-heading > span {
  color: var(--muted);
  font-size: 0.8rem;
}
.batch-log {
  max-height: min(52vh, 520px);
  min-height: 180px;
  overflow: auto;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--surface);
  overscroll-behavior: contain;
}
.batch-log-row {
  display: grid;
  grid-template-columns: 78px minmax(100px, 1fr) 48px minmax(80px, auto) 92px;
  align-items: center;
  gap: 10px;
  min-height: 38px;
  padding: 5px 11px;
  border-bottom: 1px solid var(--border);
  font-size: 0.85rem;
}
.batch-log-row:last-child {
  border-bottom: 0;
}
.batch-log-row time,
.batch-score {
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}
.contestant-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.batch-label {
  color: var(--muted);
  font-family: var(--font-mono, monospace);
}
.batch-verdict {
  font-weight: 650;
}
.verdict-accepted,
.verdict-ac,
.verdict-ok {
  color: #16a34a;
}
.verdict-wrong-answer,
.verdict-wa,
.verdict-time-limit-exceeded,
.verdict-runtime-error {
  color: #dc2626;
}
.empty-state {
  margin: 0;
  padding: 18px 8px;
  color: var(--muted);
  text-align: center;
}
@media (max-width: 600px) {
  .batch-toolbar {
    align-items: stretch;
  }
  .batch-picker {
    width: 100%;
  }
  .batch-picker select {
    width: 100%;
  }
  .batch-counts {
    gap: 10px 16px;
  }
  .run-status {
    margin-left: 0;
  }
  .batch-log-row {
    grid-template-columns: 50px minmax(45px, 1fr) 26px 42px 58px;
    gap: 5px;
    padding-inline: 7px;
    font-size: 0.72rem;
  }
  .batch-log-row time {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .batch-score {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 0.68rem;
  }
}
</style>
