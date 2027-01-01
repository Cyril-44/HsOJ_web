<script setup lang="ts">
import { computed, onUnmounted, ref, shallowReactive, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { contestApi } from '../api'
import type { ContestBatch, ContestProblem } from '../types'
import { useAuthStore } from '../../auth/stores/auth'
import FileUploadField, {
  type UnifiedUploadRequest,
} from '../../file/FileUploadField.vue'
import { uploadAccountKey, uploadQueue } from '../../file/upload-jobs'
import { createUploadId, toUploadJobProgress } from '../../file/upload-stream'
import BatchMonitor from './BatchMonitor.vue'
import { getApiErrorMessage } from '../../../shared/api/http'
import { notify } from '../../../shared/notifications/notifications'
import ConfirmDialog from '../../../shared/components/ConfirmDialog.vue'
import BatchRunPicker from './BatchRunPicker.vue'
import { useBatchRuns } from '../useBatchRuns'

type StagedGroup =
  | { id: string; kind: 'zip'; file: File }
  | {
      id: string
      kind: 'folder'
      folderName: string
      files: Array<{ file: File; path: string }>
    }
  | {
      id: string
      kind: 'loose'
      contestant: string
      files: File[]
    }
  | { id: string; kind: 'link'; url: string }

const props = withDefaults(
  defineProps<{
    contestId: string
    contestName?: string
    active: boolean
    canCreate: boolean
    problems?: ContestProblem[]
  }>(),
  {
    contestName: '',
    problems: () => [],
  },
)
const emit = defineEmits<{ viewStatistics: [batchId: string] }>()
const { t } = useI18n()
const auth = useAuthStore()
const runs = useBatchRuns(() => props.contestId)
const maxArchiveBytes = computed(() => runs.page?.maxUploadBytes)
const stopConfirm = ref<InstanceType<typeof ConfirmDialog> | null>(null)
const batch = ref<ContestBatch | null>(null)
const stagedGroups = ref<StagedGroup[]>([])
const retrySnapshots = shallowReactive(new Map<string, StagedGroup[]>())
let stagedSeq = 0
const monitor = ref<InstanceType<typeof BatchMonitor> | null>(null)
const uploading = ref(false)
const renameDraft = ref('')
const renameDirty = ref(false)
const renaming = ref(false)
const terminating = ref(false)
const error = ref('')
let selectionEpoch = 0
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
const preparationMetric = computed(() => {
  const prep = batch.value?.preparation
  if (!prep) return null
  const useBytes = ['receiving', 'downloading'].includes(prep.phase)
  const current = useBytes ? prep.bytes : prep.completed
  const total = useBytes ? prep.totalBytes : prep.total
  if (useBytes && current !== undefined && total !== undefined && total > 0)
    return {
      current: formatBytes(current),
      total: formatBytes(total),
      percent: Math.max(0, Math.min(100, Math.round((current / total) * 100))),
    }
  if (!useBytes && current !== undefined && total !== undefined && total > 0)
    return {
      current: String(current),
      total: String(total),
      percent: Math.max(0, Math.min(100, Math.round((current / total) * 100))),
    }
  if (useBytes && current !== undefined && current > 0)
    return { current: formatBytes(current), total: '', percent: null }
  return null
})
function safeLinkLabel(raw: string) {
  try {
    return new URL(raw).host || t('contest.batch.linkUpload')
  } catch {
    return t('contest.batch.linkUpload')
  }
}
function safeErrorDetail(raw: string) {
  return raw.replace(/https?:\/\/[^\s"'<>]+/gi, (value) => {
    try {
      return new URL(value).host
    } catch {
      return t('contest.batch.linkUpload')
    }
  })
}
function preparationErrorCode(code: string) {
  if (code === 'import_rate_limited') return t('apiError.import_rate_limited')
  if (code.startsWith('contest_batch_')) return t(`apiError.${code}`)
  return code
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KiB`
  return `${bytes} B`
}

const stagedLocalBytes = computed(() => totalLocalBytes(stagedGroups.value))

function totalLocalBytes(groups: StagedGroup[]) {
  let total = 0
  for (const group of groups) {
    if (group.kind === 'zip') total += group.file.size
    else if (group.kind === 'folder')
      for (const item of group.files) total += item.file.size
    else if (group.kind === 'loose')
      for (const file of group.files) total += file.size
  }
  return total
}

const stagedItemSummary = computed(() => {
  let files = 0
  for (const group of stagedGroups.value) {
    if (group.kind === 'zip' || group.kind === 'link') files += 1
    else files += group.files.length
  }
  return { groups: stagedGroups.value.length, files }
})

function nextDefaultContestant(): string {
  let index = 1
  const existing = new Set(
    stagedGroups.value
      .filter(
        (g): g is Extract<StagedGroup, { kind: 'loose' }> => g.kind === 'loose',
      )
      .map((g) => g.contestant.trim().toLowerCase()),
  )
  while (existing.has(`contestant-${index}`)) index++
  return `Contestant-${index}`
}

function stageBatchUpload(req: UnifiedUploadRequest): boolean {
  if (!props.canCreate || uploading.value) return false
  error.value = ''
  if (req.kind === 'link') {
    const urls = req.urls.map((u) => u.trim()).filter(Boolean)
    if (!urls.length) return false
    for (const url of urls) {
      stagedGroups.value.push({
        id: `stage-${++stagedSeq}`,
        kind: 'link',
        url,
      })
    }
    return true
  }

  if (!req.files.length) return false
  let incomingBytes = 0
  for (const file of req.files) {
    const isZip = file.name.toLowerCase().endsWith('.zip')
    if (isZip && file.size <= 0) {
      error.value = 'contest.batch.emptyFile'
      notify(t('contest.batch.emptyFile'), 'error')
      return false
    }
    incomingBytes += file.size
  }
  if (
    maxArchiveBytes.value &&
    stagedLocalBytes.value + incomingBytes > maxArchiveBytes.value
  ) {
    error.value = t('contest.batch.tooLarge', {
      limit: formatBytes(maxArchiveBytes.value),
    })
    notify(error.value, 'error')
    return false
  }

  const zips: File[] = []
  const folderFiles: Array<{ file: File; path: string }> = []
  const looseFiles: File[] = []

  for (const file of req.files) {
    const rel = (
      file as File & { webkitRelativePath?: string }
    ).webkitRelativePath?.replace(/\\/g, '/')
    if (file.name.toLowerCase().endsWith('.zip') && !rel?.includes('/')) {
      zips.push(file)
    } else if (rel && rel.includes('/')) {
      folderFiles.push({ file, path: rel })
    } else {
      looseFiles.push(file)
    }
  }

  for (const zip of zips) {
    stagedGroups.value.push({
      id: `stage-${++stagedSeq}`,
      kind: 'zip',
      file: zip,
    })
  }
  if (folderFiles.length > 0) {
    const firstSeg = folderFiles[0]!.path.split('/')[0] || 'folder'
    stagedGroups.value.push({
      id: `stage-${++stagedSeq}`,
      kind: 'folder',
      folderName: firstSeg,
      files: folderFiles,
    })
  }
  if (looseFiles.length > 0) {
    stagedGroups.value.push({
      id: `stage-${++stagedSeq}`,
      kind: 'loose',
      contestant: nextDefaultContestant(),
      files: looseFiles,
    })
  }
  return true
}

function removeStagedGroup(id: string) {
  stagedGroups.value = stagedGroups.value.filter((g) => g.id !== id)
}

function clearStagedGroups() {
  stagedGroups.value = []
  error.value = ''
}

function startStagedBatch(retryId?: string) {
  const groups = retryId ? retrySnapshots.get(retryId) : stagedGroups.value
  if (!props.canCreate || uploading.value || !groups?.length)
    return
  if (!uploadQueue.canEnqueue()) {
    notify(t('uploadQueue.capacity'), 'error')
    return
  }
  for (const group of groups) {
    if (group.kind === 'loose') {
      const c = group.contestant.trim()
      if (
        !c ||
        c.includes('/') ||
        c.includes('\\') ||
        c === '.' ||
        c === '..'
      ) {
        error.value = 'contest.batch.contestantRequired'
        notify(t('contest.batch.contestantRequired'), 'error')
        return
      }
    }
  }
  if (maxArchiveBytes.value && totalLocalBytes(groups) > maxArchiveBytes.value) {
    error.value = t('contest.batch.tooLarge', {
      limit: formatBytes(maxArchiveBytes.value),
    })
    notify(error.value, 'error')
    return
  }

  error.value = ''
  const snapshot = groups.map((group) => ({ ...group }))
  const contestId = props.contestId
  const uploadId = createUploadId()

  let payload: Parameters<typeof contestApi.createBatchTestQueued>[1]
  let labelSummary = ''
  let fileNames: string[] | undefined

  if (snapshot.length === 1 && snapshot[0]!.kind === 'zip') {
    const file = snapshot[0]!.file
    payload = { kind: 'file', file }
    labelSummary = file.name
    fileNames = [file.name]
  } else if (snapshot.length === 1 && snapshot[0]!.kind === 'link') {
    payload = { kind: 'link', url: snapshot[0]!.url }
    labelSummary = t('contest.batch.linkUpload')
  } else {
    const archives: File[] = []
    const looseFiles: File[] = []
    const names: string[] = []
    const groups: Array<
      | { kind: 'zip' }
      | { kind: 'loose'; paths: string[] }
      | { kind: 'link'; url: string; name?: string }
    > = []
    for (const group of snapshot) {
      if (group.kind === 'zip') {
        groups.push({ kind: 'zip' })
        archives.push(group.file)
        names.push(group.file.name)
      } else if (group.kind === 'folder') {
        groups.push({
          kind: 'loose',
          paths: group.files.map((f) => f.path),
        })
        for (const item of group.files) {
          looseFiles.push(item.file)
          names.push(item.path)
        }
      } else if (group.kind === 'loose') {
        const prefix = group.contestant.trim()
        groups.push({
          kind: 'loose',
          paths: group.files.map((f) => `${prefix}/${f.name}`),
        })
        for (const file of group.files) {
          looseFiles.push(file)
          names.push(`${prefix}/${file.name}`)
        }
      } else {
        groups.push({ kind: 'link', url: group.url })
        names.push(safeLinkLabel(group.url))
      }
    }
    payload = {
      kind: 'stitched',
      manifest: { groups },
      archives,
      looseFiles,
    }
    labelSummary = `${snapshot.length} ${t('contest.batch.stagedUploadsUnit')}`
    fileNames = names.slice(0, 12)
  }

  const accepted = uploadQueue.enqueue({
    id: uploadId,
    label: `${t('contest.batch.title')} · ${labelSummary}`,
    fileNames,
    account: uploadAccountKey(auth.user?.id),
    initialPhase: 'queued',
    run: async (onProgress, signal) => {
      uploading.value = true
      try {
        const created = await contestApi.createBatchTestQueued(
          contestId,
          payload,
          {
            uploadId,
            signal,
            onProgress: (event) =>
              onProgress(
                event.phase === 'progressUnavailable'
                  ? { phase: 'waitingServer' }
                  : toUploadJobProgress(event),
              ),
          },
        )
        if (disposed || contestId !== props.contestId) return
        retrySnapshots.set(created.id, snapshot)
        const sameRun = batch.value?.id === created.id
        selectBatch(created)
        if (sameRun) monitor.value?.reload()
        void runs.load()
        notify(t('contest.batch.queued'), 'success')
      } catch (cause) {
        if (!disposed && contestId === props.contestId) {
          error.value = getApiErrorMessage(cause)
        }
        throw cause
      } finally {
        if (!disposed && contestId === props.contestId) uploading.value = false
      }
    },
  })
  if (accepted && !retryId) stagedGroups.value = []
}

function updateView(value: ContestBatch) {
  if (value.id !== batch.value?.id || value.contestId !== props.contestId)
    return
  batch.value = value
  const item = runs.page?.items.find((item) => item.id === value.id)
  if (item) {
    // Keep menu rows stable while the monitor refreshes counts and logs.
    Object.assign(item, value, { entries: [], activePrograms: [], logs: [] })
  }
  if (value.status !== 'failed' && value.status !== 'preparing')
    retrySnapshots.delete(value.id)
}

function selectBatch(item: ContestBatch) {
  selectionEpoch++
  batch.value = item
}

async function loadList() {
  const result = await runs.load()
  if (result?.items[0] && !batch.value) selectBatch(result.items[0])
}

function batchDisplayName(item?: ContestBatch | null): string {
  const custom = item?.name?.trim() ?? ''
  if (custom) return custom
  return props.contestName?.trim() ?? ''
}

const canSaveRename = computed(() => {
  const current = batch.value
  if (!current || renaming.value) return false
  const next = renameDraft.value.trim() || (props.contestName?.trim() ?? '')
  return next !== batchDisplayName(current)
})

const activeRun = computed(
  () =>
    batch.value &&
    ['preparing', 'queued', 'running'].includes(batch.value.status),
)

async function terminateBatch() {
  const current = batch.value
  if (!current?.canTerminate || !activeRun.value || terminating.value) return
  const epoch = selectionEpoch
  terminating.value = true
  try {
    const updated = await contestApi.terminateBatchTest(
      props.contestId,
      current.id,
      t('contest.batch.terminateReason'),
    )
    if (disposed || epoch !== selectionEpoch || batch.value?.id !== current.id)
      return
    updateView(updated)
    monitor.value?.reload()
    notify(t('contest.batch.terminated'), 'success')
  } catch (cause) {
    if (!disposed && epoch === selectionEpoch && batch.value?.id === current.id)
      notify(getApiErrorMessage(cause), 'error')
  } finally {
    terminating.value = false
  }
}

async function saveBatchName() {
  const current = batch.value
  if (!current || !canSaveRename.value) return
  const epoch = selectionEpoch
  renaming.value = true
  try {
    const updated = await contestApi.renameBatchTest(
      props.contestId,
      current.id,
      renameDraft.value.trim(),
    )
    if (disposed || epoch !== selectionEpoch || batch.value?.id !== current.id)
      return
    // A monitor read started before this PATCH may still carry the old name.
    monitor.value?.reload()
    batch.value = { ...batch.value, name: updated.name }
    renameDraft.value = batchDisplayName(batch.value)
    renameDirty.value = false
    notify(t('contest.batch.renamed'), 'success')
  } catch (cause) {
    if (!disposed && epoch === selectionEpoch)
      notify(getApiErrorMessage(cause), 'error')
  } finally {
    renaming.value = false
  }
}

watch(
  [() => batch.value?.id, () => batch.value?.name, () => props.contestName],
  ([id], [previousId]) => {
    if (id !== previousId) {
      renameDirty.value = false
      renameDraft.value = batchDisplayName(batch.value)
      return
    }
    if (!renameDirty.value && !renaming.value) {
      renameDraft.value = batchDisplayName(batch.value)
    }
  },
  { immediate: true },
)
// A page requested before a rename can also arrive after the PATCH.
watch(
  [() => runs.page, () => batch.value?.id, () => batch.value?.name],
  ([page, id, name]) => {
    const item = page?.items.find((row) => row.id === id)
    if (item) item.name = name
  },
)
watch(
  () => props.contestId,
  () => {
    selectionEpoch++
    batch.value = null
    error.value = ''
    stagedGroups.value = []
    retrySnapshots.clear()
  },
)
watch(
  [() => props.active, () => props.contestId],
  ([active]) => {
    if (active && !runs.page && !runs.loading) void loadList()
  },
  { immediate: true },
)
onUnmounted(() => {
  disposed = true
  selectionEpoch++
})
</script>

<template>
  <section class="batch-tests" :aria-label="$t('contest.batch.title')">
    <header class="batch-toolbar">
      <div v-if="canCreate" class="batch-upload">
        <FileUploadField
          upload-menu
          target="local"
          accept=".zip,.cpp,.cc,.cxx,application/zip,text/plain"
          multiple
          show-folder-picker
          allow-multiple-links
          :max-bytes="maxArchiveBytes"
          :disabled="uploading"
          :button-label="
            stagedGroups.length
              ? $t('contest.batch.addMoreFiles')
              : $t('contest.batch.uploadZip')
          "
          :enqueue-upload="stageBatchUpload"
        />
      </div>
      <form v-if="batch" class="batch-rename" @submit.prevent="saveBatchName">
        <input
          v-model="renameDraft"
          type="text"
          maxlength="120"
          :aria-label="$t('contest.batch.name')"
          :placeholder="contestName || $t('contest.batch.namePlaceholder')"
          :disabled="renaming"
          @input="renameDirty = true"
        />
        <button
          type="submit"
          :disabled="!canSaveRename"
          :title="
            $t(renaming ? 'contest.batch.savingName' : 'contest.batch.saveName')
          "
          :aria-label="
            $t(renaming ? 'contest.batch.savingName' : 'contest.batch.saveName')
          "
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2.3"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="m4.5 12.5 5 5 10-11" />
          </svg>
        </button>
      </form>
      <BatchRunPicker
        :runs="runs"
        :selected-id="batch?.id ?? ''"
        :current="batch"
        @select="selectBatch"
        @retry="loadList"
      />
    </header>

    <section
      v-if="canCreate && stagedGroups.length"
      class="batch-staged-card"
      :aria-label="$t('contest.batch.stagedTitle')"
    >
      <div class="batch-staged-header">
        <div class="batch-staged-summary">
          <strong>{{ $t('contest.batch.stagedTitle') }}</strong>
          <span class="muted">
            {{
              $t('contest.batch.stagedSummary', {
                groups: stagedItemSummary.groups,
                files: stagedItemSummary.files,
              })
            }}
            <template v-if="stagedLocalBytes > 0">
              · {{ formatBytes(stagedLocalBytes) }}
            </template>
          </span>
        </div>
        <div class="batch-staged-actions">
          <button
            type="button"
            class="secondary"
            :disabled="uploading"
            @click="clearStagedGroups"
          >
            {{ $t('contest.batch.clearStaged') }}
          </button>
          <button
            type="button"
            class="primary"
            :disabled="uploading"
            @click="startStagedBatch()"
          >
            {{ $t('contest.batch.startBatch') }}
          </button>
        </div>
      </div>

      <ul class="batch-staged-list">
        <li
          v-for="group in stagedGroups"
          :key="group.id"
          class="batch-staged-item"
        >
          <template v-if="group.kind === 'zip'">
            <span class="staged-badge">ZIP</span>
            <span class="staged-name" :title="group.file.name">{{
              group.file.name
            }}</span>
            <small class="muted">{{ formatBytes(group.file.size) }}</small>
          </template>
          <template v-else-if="group.kind === 'folder'">
            <span class="staged-badge">{{
              $t('contest.batch.folderBadge')
            }}</span>
            <span class="staged-name"
              >{{ group.folderName }}/ ({{ group.files.length }})</span
            >
            <small class="muted">{{
              group.files
                .slice(0, 3)
                .map((f) => f.path)
                .join(', ')
            }}</small>
          </template>
          <template v-else-if="group.kind === 'loose'">
            <span class="staged-badge">{{
              $t('contest.batch.looseBadge')
            }}</span>
            <label class="staged-contestant-field">
              <span>{{ $t('contest.batch.contestantCode') }}</span>
              <input
                v-model="group.contestant"
                type="text"
                maxlength="120"
                :placeholder="$t('contest.batch.contestantPlaceholder')"
              />
            </label>
            <span
              class="staged-name"
              :title="group.files.map((f) => f.name).join(', ')"
              >{{ group.files.map((f) => f.name).join(', ') }}</span
            >
          </template>
          <template v-else>
            <span class="staged-badge">URL</span>
            <span class="staged-name" :title="safeLinkLabel(group.url)">{{
              safeLinkLabel(group.url)
            }}</span>
          </template>
          <button
            type="button"
            class="staged-remove"
            :aria-label="$t('common.delete')"
            :disabled="uploading"
            @click="removeStagedGroup(group.id)"
          >
            ×
          </button>
        </li>
      </ul>
    </section>

    <p v-if="error" class="batch-error" role="alert">
      {{ error.startsWith('contest.batch.') ? $t(error) : error }}
      <button type="button" class="text-button" @click="error = ''">
        {{ $t('common.close') }}
      </button>
    </p>

    <div v-if="batch" class="batch-run">
      <div class="batch-progress-card">
        <div v-if="batch.status !== 'failed'" class="batch-summary">
          <div v-if="batch.status === 'preparing'" class="preparation-status">
            <span class="run-status is-preparing">{{
              $t('contest.batch.status.preparing')
            }}</span>
            <strong>{{
              $t(
                `contest.batch.preparation.${batch.preparation?.phase ?? 'waiting'}`,
              )
            }}</strong>
            <span v-if="preparationMetric">
              {{ preparationMetric.current
              }}<template v-if="preparationMetric.total">
                / {{ preparationMetric.total }}</template
              >
            </span>
          </div>
          <div v-else class="batch-counts">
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
          </div>
          <span
            v-if="batch.status !== 'preparing'"
            class="run-status"
            :class="`is-${batch.status}`"
            >{{ $t(`contest.batch.status.${batch.status}`) }}</span
          >
          <template v-if="activeRun && batch.canTerminate">
            <button
              type="button"
              class="danger batch-stop-btn"
              :disabled="terminating"
              @click="stopConfirm?.show($event)"
            >
              {{ $t('contest.batch.terminate') }}
            </button>
            <ConfirmDialog
              v-if="active"
              :key="batch.id"
              ref="stopConfirm"
              compact
              danger
              :title="$t('contest.batch.terminate')"
              :message="
                $t('contest.batch.terminateConfirm', {
                  name:
                    batchDisplayName(batch) ||
                    new Date(batch.createdAt).toLocaleString(),
                })
              "
              @confirm="terminateBatch"
            />
          </template>
          <button
            v-else-if="!activeRun && batch.totalSolutions > 0"
            type="button"
            class="secondary batch-stats-btn"
            @click="emit('viewStatistics', batch.id)"
          >
            {{ $t('contest.batch.viewStatistics') }}
          </button>
        </div>
        <div
          v-if="batch.status === 'preparing'"
          class="progress-track"
          :class="{ 'is-indeterminate': preparationMetric?.percent == null }"
          role="progressbar"
          :aria-valuenow="preparationMetric?.percent ?? undefined"
          aria-valuemin="0"
          aria-valuemax="100"
          :aria-label="$t('contest.batch.preparationProgress')"
        >
          <span
            :style="
              preparationMetric?.percent != null
                ? { width: `${preparationMetric.percent}%` }
                : undefined
            "
          />
        </div>
        <div v-if="batch.status === 'failed'" class="batch-error" role="alert">
          {{
            batch.preparation?.error?.code
              ? preparationErrorCode(batch.preparation.error.code)
              : $t('contest.batch.preparationFailed')
          }}
          <span v-if="batch.preparation?.error?.message">
            · {{ safeErrorDetail(batch.preparation.error.message) }}</span
          >
          <button
            type="button"
            class="text-button"
            v-if="canCreate && retrySnapshots.has(batch.id)"
            :disabled="uploading"
            @click="startStagedBatch(batch.id)"
          >
            {{ $t('contest.batch.retryPreparation') }}
          </button>
        </div>
        <div
          v-if="batch.status !== 'preparing' && batch.status !== 'failed'"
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

      <BatchMonitor
        ref="monitor"
        :key="batch.id"
        :batch-id="batch.id"
        :contest-id="contestId"
        :active="active"
        @snapshot="updateView"
      />
    </div>
    <p v-else-if="runs.loading" class="empty-state">
      {{ $t('contest.batch.loading') }}
    </p>
    <p v-else-if="runs.error" class="batch-error" role="alert">
      {{ runs.error }}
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
.batch-run {
  display: grid;
  gap: 14px;
  min-width: 0;
}
.batch-toolbar {
  display: flex;
  align-items: center;
  gap: 16px;
  min-width: 0;
}
.batch-upload {
  flex: none;
}
.batch-rename {
  display: flex;
  align-items: center;
  flex: 1;
  min-width: 0;
  margin: 0;
  gap: 4px;
}
.batch-rename input {
  flex: 1;
  min-width: 0;
  height: 34px;
  padding: 0 6px;
  border: 0;
  border-bottom: 1px solid var(--border);
  border-radius: 0;
  background: transparent;
  color: var(--text);
  text-align: center;
  font-weight: 600;
}
.batch-rename input:focus {
  outline: none;
  box-shadow: none;
  border-color: var(--primary);
}
.batch-rename button {
  display: grid;
  place-items: center;
  flex: none;
  width: 32px;
  height: 32px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--primary);
}
.batch-rename button:hover:enabled {
  background: color-mix(in srgb, var(--primary) 12%, transparent);
}
.batch-rename button:disabled {
  color: var(--muted);
}
.batch-rename svg {
  width: 20px;
}
.batch-picker {
  margin-left: auto;
  width: clamp(210px, 30%, 340px);
}
.batch-staged-card {
  display: grid;
  gap: 10px;
  padding: 12px 14px;
  border: 1px solid var(--border);
  border-radius: 7px;
  background: var(--surface);
}
.batch-staged-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}
.batch-staged-summary {
  display: flex;
  align-items: baseline;
  gap: 8px;
  flex-wrap: wrap;
  font-size: 0.88rem;
}
.batch-staged-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}
.batch-staged-list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: grid;
  gap: 6px;
}
.batch-staged-item {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  padding: 6px 10px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--surface-muted);
  font-size: 0.82rem;
}
.staged-badge {
  padding: 2px 7px;
  border-radius: 4px;
  background: color-mix(in srgb, var(--primary) 14%, transparent);
  color: var(--primary);
  font-size: 0.74rem;
  font-weight: 700;
}
.staged-name {
  flex: 1 1 160px;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: var(--font-mono, monospace);
}
.staged-contestant-field {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 0.8rem;
}
.staged-contestant-field input {
  width: 130px;
  height: 28px;
  padding: 2px 8px;
  font-size: 0.8rem;
}
.staged-remove {
  margin-left: auto;
  border: 0;
  padding: 2px 6px;
  background: transparent;
  color: var(--muted);
  font-size: 1rem;
  line-height: 1;
  cursor: pointer;
}
.staged-remove:hover:not(:disabled) {
  color: var(--danger, #dc2626);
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
.batch-summary {
  display: flex;
  align-items: center;
  gap: 12px;
}
.batch-counts,
.preparation-status {
  flex: 1;
  min-width: 0;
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
  padding: 3px 9px;
  border-radius: 999px;
  font-size: 0.78rem !important;
  font-weight: 600;
}
.run-status.is-queued {
  color: #64748b;
  background: color-mix(in srgb, #64748b 14%, transparent);
}
.run-status.is-running {
  color: light-dark(#0284c7, #38bdf8);
  background: color-mix(in srgb, #38bdf8 16%, transparent);
}
.run-status.is-preparing {
  color: light-dark(#b45309, #fbbf24);
  background: color-mix(in srgb, #f59e0b 16%, transparent);
}
.run-status.is-done {
  color: #15803d;
  background: color-mix(in srgb, #22c55e 14%, transparent);
}
.run-status.is-failed {
  color: light-dark(#dc2626, #f87171);
  background: color-mix(in srgb, #ef4444 14%, transparent);
}
.run-status.is-terminated {
  color: #64748b;
  background: color-mix(in srgb, #64748b 14%, transparent);
}
.batch-stop-btn,
.batch-stats-btn {
  flex: none;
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
.progress-track.is-indeterminate span {
  width: 35%;
  animation: batch-progress-indeterminate 1.4s ease-in-out infinite alternate;
}
@keyframes batch-progress-indeterminate {
  from {
    transform: translateX(0);
  }
  to {
    transform: translateX(185%);
  }
}
.preparation-status {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  flex-wrap: wrap;
}
.empty-state {
  margin: 0;
  padding: 18px 8px;
  color: var(--muted);
  text-align: center;
}
@media (max-width: 760px) {
  .batch-toolbar {
    flex-wrap: wrap;
    gap: 8px;
  }
  .batch-rename {
    order: 1;
    flex-basis: 100%;
  }
  .batch-picker {
    flex: 1 1 128px;
  }
  .batch-summary {
    flex-wrap: wrap;
    gap: 8px;
  }
  .batch-counts {
    flex-basis: 100%;
    gap: 6px 14px;
  }
  .batch-stop-btn,
  .batch-stats-btn {
    margin-left: auto;
  }
}
</style>
