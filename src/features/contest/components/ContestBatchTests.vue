<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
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
import ReasonAction from '../../../shared/components/ReasonAction.vue'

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
const maxArchiveBytes = ref<number>()
const batches = ref<ContestBatch[]>([])
const selectedId = ref('')
const batch = ref<ContestBatch | null>(null)
const stagedGroups = ref<StagedGroup[]>([])
const retrySnapshots = new Map<string, StagedGroup[]>()
let stagedSeq = 0
const monitor = ref<InstanceType<typeof BatchMonitor> | null>(null)
const loadingList = ref(true)
const hasLoadedList = ref(false)
const uploading = ref(false)
const renameDraft = ref('')
const renameDirty = ref(false)
const renaming = ref(false)
const terminating = ref(false)
const error = ref('')
const errorKind = ref<'load' | 'list' | 'upload'>('load')
let listEpoch = 0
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
const orderedBatches = computed(() => batches.value)
const batchPage = ref(1)
const batchTotal = ref(0)
const loadingMoreBatches = ref(false)
const batchPageSize = 20
const hasMoreBatches = computed(
  () => batchPage.value * batchPageSize < batchTotal.value,
)

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KiB`
  return `${bytes} B`
}

const stagedLocalBytes = computed(() => {
  let total = 0
  for (const group of stagedGroups.value) {
    if (group.kind === 'zip') total += group.file.size
    else if (group.kind === 'folder')
      for (const item of group.files) total += item.file.size
    else if (group.kind === 'loose')
      for (const file of group.files) total += file.size
  }
  return total
})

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
      errorKind.value = 'upload'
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
    errorKind.value = 'upload'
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
  if (errorKind.value === 'upload') error.value = ''
}

function startStagedBatch() {
  if (!props.canCreate || uploading.value || stagedGroups.value.length === 0)
    return
  if (!uploadQueue.canEnqueue()) {
    notify(t('uploadQueue.capacity'), 'error')
    return
  }
  for (const group of stagedGroups.value) {
    if (group.kind === 'loose') {
      const c = group.contestant.trim()
      if (
        !c ||
        c.includes('/') ||
        c.includes('\\') ||
        c === '.' ||
        c === '..'
      ) {
        errorKind.value = 'upload'
        error.value = 'contest.batch.contestantRequired'
        notify(t('contest.batch.contestantRequired'), 'error')
        return
      }
    }
  }
  if (maxArchiveBytes.value && stagedLocalBytes.value > maxArchiveBytes.value) {
    errorKind.value = 'upload'
    error.value = t('contest.batch.tooLarge', {
      limit: formatBytes(maxArchiveBytes.value),
    })
    notify(error.value, 'error')
    return
  }

  error.value = ''
  const snapshot = stagedGroups.value.slice()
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
        const existingIndex = batches.value.findIndex(
          (item) => item.id === created.id,
        )
        if (existingIndex >= 0) batches.value[existingIndex] = created
        else batches.value.unshift(created)
        batchTotal.value = Math.max(
          batchTotal.value + (existingIndex < 0 ? 1 : 0),
          batches.value.length,
        )
        selectionEpoch++
        retrySnapshots.set(created.id, snapshot)
        batch.value = created
        if (selectedId.value === created.id) monitor.value?.reload()
        else selectedId.value = created.id
        void loadList(created.id)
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
  if (accepted) stagedGroups.value = []
}

function updateView(value: ContestBatch) {
  if (value.id !== selectedId.value || value.contestId !== props.contestId)
    return
  batch.value = value
  if (value.status === 'failed') {
    const staged = retrySnapshots.get(value.id)
    if (staged) stagedGroups.value = staged
    retrySnapshots.delete(value.id)
  } else if (value.status !== 'preparing') retrySnapshots.delete(value.id)
  const index = batches.value.findIndex((item) => item.id === value.id)
  if (index >= 0)
    batches.value[index] = {
      ...value,
      entries: [],
      activePrograms: [],
      logs: [],
    }
}

async function loadList(preferredId?: string) {
  const epoch = ++listEpoch
  batchPage.value = 1
  loadingList.value = true
  error.value = ''
  try {
    const result = await contestApi.batchTests(props.contestId, {
      page: 1,
      pageSize: batchPageSize,
    })
    if (epoch !== listEpoch) return
    maxArchiveBytes.value = result.maxUploadBytes
    const preferredBatch = preferredId
      ? batches.value.find((item) => item.id === preferredId)
      : undefined
    batches.value = result.items
    if (
      preferredBatch &&
      !batches.value.some((item) => item.id === preferredBatch.id)
    )
      batches.value.unshift(preferredBatch)
    batchTotal.value = Math.max(result.total, batches.value.length)
    batchPage.value = result.page
    hasLoadedList.value = true
    error.value = ''
    const target =
      preferredId &&
      (preferredBatch || result.items.some((item) => item.id === preferredId))
        ? preferredId
        : result.items.some((item) => item.id === selectedId.value)
          ? selectedId.value
          : (result.items[0]?.id ?? '')
    if (target !== selectedId.value) selectedId.value = target
    else if (!target) batch.value = null
  } catch (cause) {
    if (epoch === listEpoch) {
      errorKind.value = 'list'
      error.value = getApiErrorMessage(cause)
    }
  } finally {
    if (epoch === listEpoch) loadingList.value = false
  }
}

async function loadMoreBatches() {
  if (loadingMoreBatches.value || !hasMoreBatches.value) return
  const epoch = listEpoch
  const contestId = props.contestId
  loadingMoreBatches.value = true
  try {
    const result = await contestApi.batchTests(contestId, {
      page: batchPage.value + 1,
      pageSize: batchPageSize,
    })
    if (epoch !== listEpoch || contestId !== props.contestId) return
    const known = new Set(batches.value.map((item) => item.id))
    batches.value.push(...result.items.filter((item) => !known.has(item.id)))
    batchPage.value = result.page
    batchTotal.value = result.total
    error.value = ''
  } catch (cause) {
    if (epoch === listEpoch) {
      errorKind.value = 'list'
      error.value = getApiErrorMessage(cause)
    }
  } finally {
    loadingMoreBatches.value = false
  }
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

const canTerminateBatch = computed(() =>
  Boolean(
    batch.value?.canTerminate &&
    ['preparing', 'queued', 'running'].includes(batch.value.status),
  ),
)

async function terminateBatch(reason: string) {
  const current = batch.value
  if (!current || !canTerminateBatch.value || terminating.value) return
  const epoch = selectionEpoch
  terminating.value = true
  try {
    const updated = await contestApi.terminateBatchTest(
      props.contestId,
      current.id,
      reason,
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
  renaming.value = true
  try {
    const updated = await contestApi.renameBatchTest(
      props.contestId,
      current.id,
      renameDraft.value.trim(),
    )
    if (batch.value?.id === current.id) {
      batch.value = {
        ...batch.value,
        ...updated,
        logs: batch.value.logs,
        problemLabels: updated.problemLabels?.length
          ? updated.problemLabels
          : batch.value.problemLabels,
        problemProgress: updated.problemProgress?.length
          ? updated.problemProgress
          : batch.value.problemProgress,
        entries: updated.entries?.length
          ? updated.entries
          : batch.value.entries,
      }
      renameDraft.value = batchDisplayName(batch.value)
      renameDirty.value = false
    }
    const index = batches.value.findIndex((item) => item.id === updated.id)
    if (index >= 0) {
      batches.value[index] = {
        ...batches.value[index]!,
        name: updated.name,
      }
    }
    notify(t('contest.batch.renamed'), 'success')
  } catch (cause) {
    notify(getApiErrorMessage(cause), 'error')
  } finally {
    renaming.value = false
  }
}

watch(selectedId, (value) => {
  selectionEpoch++
  batch.value = batches.value.find((item) => item.id === value) ?? null
})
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
watch(
  () => props.active,
  (active) => {
    if (active && !hasLoadedList.value) void loadList()
  },
)
watch(
  () => props.contestId,
  () => {
    listEpoch++
    selectionEpoch++
    selectedId.value = ''
    maxArchiveBytes.value = undefined
    batch.value = null
    batches.value = []
    batchTotal.value = 0
    batchPage.value = 1
    hasLoadedList.value = false
    loadingMoreBatches.value = false
    stagedGroups.value = []
    retrySnapshots.clear()
    void loadList()
  },
)
onMounted(() => {
  disposed = false
  if (props.active) void loadList()
})
onUnmounted(() => {
  disposed = true
  listEpoch++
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
        <label class="batch-rename-field">
          <span>{{ $t('contest.batch.name') }}</span>
          <div class="batch-rename-controls">
            <input
              v-model="renameDraft"
              type="text"
              maxlength="120"
              :placeholder="contestName || $t('contest.batch.namePlaceholder')"
              :disabled="renaming"
              @input="renameDirty = true"
            />
            <button type="submit" class="secondary" :disabled="!canSaveRename">
              {{
                renaming
                  ? $t('contest.batch.savingName')
                  : $t('contest.batch.saveName')
              }}
            </button>
          </div>
        </label>
      </form>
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
            {{ item.name ? `${item.name} · ` : ''
            }}{{ item.ownerName ? `${item.ownerName} · ` : ''
            }}{{ new Date(item.createdAt).toLocaleString() }} ·
            {{ $t(`contest.batch.status.${item.status}`) }}
          </option>
        </select>
        <button
          v-if="hasMoreBatches"
          type="button"
          class="text-button"
          :disabled="loadingMoreBatches"
          @click="loadMoreBatches"
        >
          {{
            loadingMoreBatches
              ? $t('contest.batch.loading')
              : $t('contest.batch.loadMoreRuns')
          }}
        </button>
      </label>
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
            @click="startStagedBatch"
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
      <button
        v-if="errorKind === 'load' || errorKind === 'list'"
        type="button"
        class="text-button"
        @click="
          errorKind === 'list'
            ? hasLoadedList
              ? loadMoreBatches()
              : loadList()
            : loadList()
        "
      >
        {{ $t('common.retry') }}
      </button>
      <button v-else type="button" class="text-button" @click="error = ''">
        {{ $t('common.close') }}
      </button>
    </p>

    <div v-if="batch" class="batch-run">
      <div class="batch-progress-card">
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
            :disabled="uploading || stagedGroups.length === 0"
            @click="startStagedBatch"
          >
            {{ $t('contest.batch.retryPreparation') }}
          </button>
        </div>
        <div
          v-if="batch.status !== 'preparing' && batch.status !== 'failed'"
          class="batch-counts"
        >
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
            v-if="batch.totalSolutions > 0"
            type="button"
            class="secondary batch-stats-btn"
            @click="emit('viewStatistics', batch.id)"
          >
            {{ $t('contest.batch.viewStatistics') }}
          </button>
        </div>
        <div v-if="canTerminateBatch" class="batch-status-actions">
          <ReasonAction
            :action-label="$t('contest.batch.terminate')"
            :auto-reason="$t('contest.batch.terminateReason')"
            button-class="danger"
            :disabled="terminating"
            @run="terminateBatch"
          />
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
        v-if="selectedId"
        ref="monitor"
        :key="selectedId"
        :batch-id="selectedId"
        :contest-id="contestId"
        :active="active"
        @snapshot="updateView"
      />
    </div>
    <p v-else-if="loadingList" class="empty-state">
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
.batch-run {
  display: grid;
  gap: 14px;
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
.batch-rename {
  flex: 1 1 240px;
  min-width: min(100%, 220px);
  max-width: 420px;
  margin: 0 auto;
}
.batch-rename-field {
  display: grid;
  gap: 4px;
  color: var(--muted);
  font-size: 0.8rem;
}
.batch-rename-controls {
  display: flex;
  align-items: center;
  gap: 8px;
}
.batch-rename-controls input {
  flex: 1 1 auto;
  min-width: 0;
}
.batch-rename-controls button {
  flex-shrink: 0;
  white-space: nowrap;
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
.batch-status-actions {
  display: flex;
  justify-content: flex-end;
  margin-top: 8px;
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
@media (max-width: 600px) {
  .batch-toolbar {
    align-items: stretch;
  }
  .batch-rename {
    flex-basis: 100%;
    max-width: none;
    width: 100%;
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
}
</style>
