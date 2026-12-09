<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { contestApi } from '../api'
import type {
  ContestBatch,
  ContestBatchEntryResult,
  ContestBatchLog,
  ContestProblem,
} from '../types'
import { useAuthStore } from '../../auth/stores/auth'
import FileUploadField, {
  type UnifiedUploadRequest,
} from '../../file/FileUploadField.vue'
import { uploadAccountKey, uploadQueue } from '../../file/upload-jobs'
import {
  createUploadId,
  toUploadJobProgress,
} from '../../file/upload-stream'
import BatchScoreboardTable from './BatchScoreboardTable.vue'
import BatchJudgingLog from './BatchJudgingLog.vue'
import {
  computeCompetitionRanks,
  createBatchLogLedger,
  ledgerRows,
  reconcileBatchLogLedger,
  type BatchScoreboardCell,
  type BatchScoreboardRow,
} from '../batch-log-model'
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
const maxArchiveBytes = 32 * 1024 * 1024
type BatchViewTab = 'scoreboard' | 'logs'
const activeViewTab = ref<BatchViewTab>('scoreboard')
const batches = ref<ContestBatch[]>([])
const selectedId = ref('')
const batch = ref<ContestBatch | null>(null)
const stagedGroups = ref<StagedGroup[]>([])
const retrySnapshots = new Map<string, StagedGroup[]>()
let stagedSeq = 0
const logPanelRef = ref<InstanceType<typeof BatchJudgingLog> | null>(null)
const logLedger = ref(createBatchLogLedger())
const loadingList = ref(true)
const hasLoadedList = ref(false)
const loadingBatch = ref(false)
const loadingMoreLogs = ref(false)
const uploading = ref(false)
const renameDraft = ref('')
const renameDirty = ref(false)
const renaming = ref(false)
const terminating = ref(false)
const error = ref('')
const errorKind = ref<'load' | 'list' | 'upload'>('load')
let listEpoch = 0
let selectionEpoch = 0
let request: AbortController | null = null
let pollTimer = 0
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

/** Preserve configured problem order and original user casing. */
const orderedLabels = computed<string[]>(() => {
  const current = batch.value
  const out: string[] = []
  const seen = new Set<string>()
  const push = (raw: string | undefined) => {
    const trimmed = raw?.trim()
    if (!trimmed) return
    const fold = trimmed.toLowerCase()
    if (seen.has(fold)) return
    seen.add(fold)
    out.push(trimmed)
  }
  for (const label of current?.problemLabels ?? []) push(label)
  if (out.length === 0) {
    for (const p of props.problems) push(p.label)
  }
  for (const e of current?.entries ?? []) push(e.label)
  for (const a of current?.activePrograms ?? []) push(a.label)
  for (const l of current?.logs ?? []) {
    if (l.kind === 'result') push(l.label)
  }
  return out
})

const activeProgramMap = computed(() => {
  const map = new Map<
    string,
    { phase: string; completed: number; total: number; submissionId?: string }
  >()
  if (batch.value?.status === 'terminated') return map
  for (const p of batch.value?.activePrograms ?? []) {
    map.set(`${p.contestant.toLowerCase()}\x00${p.label.toLowerCase()}`, {
      phase: p.phase,
      completed: p.completed,
      total: p.total,
      submissionId: p.submissionId,
    })
  }
  return map
})

/** Merged per-(contestant, label) cells combining backend entries, live logs, and activePrograms. */
const mergedCellMap = computed(() => {
  const current = batch.value
  const map = new Map<string, ContestBatchEntryResult>()
  const canonicalContestant = new Map<string, string>()
  const canonicalLabel = new Map<string, string>()
  for (const l of orderedLabels.value) canonicalLabel.set(l.toLowerCase(), l)

  const upsert = (entry: ContestBatchEntryResult) => {
    const cFold = entry.contestant.toLowerCase()
    const lFold = entry.label.toLowerCase()
    const key = `${cFold}\x00${lFold}`
    const prev = map.get(key)
    const cName = canonicalContestant.get(cFold) ?? entry.contestant
    if (!canonicalContestant.has(cFold)) canonicalContestant.set(cFold, cName)
    const lName = canonicalLabel.get(lFold) ?? entry.label
    map.set(key, {
      ...entry,
      submissionId: entry.submissionId ?? prev?.submissionId,
      contestant: cName,
      label: lName,
    })
  }

  for (const entry of current?.entries ?? [])
    upsert(
      current?.status === 'terminated' &&
        (entry.status === 'queued' || entry.status === 'running')
        ? { ...entry, status: 'terminated' }
        : entry,
    )
  for (const item of current?.logs ?? []) {
    if (item.kind !== 'result') continue
    upsert({
      contestant: item.contestant,
      label: item.label,
      submissionId: item.submissionId,
      status: 'done',
      verdict: item.verdict,
      score: item.score,
      maxScore: item.maxScore,
      finishedAt: item.finishedAt,
    })
  }
  for (const prog of current?.activePrograms ?? []) {
    const key = `${prog.contestant.toLowerCase()}\x00${prog.label.toLowerCase()}`
    const existing = map.get(key)
    if (!existing) {
      upsert({
        contestant: prog.contestant,
        label: prog.label,
        submissionId: prog.submissionId,
        status: 'running',
        verdict: prog.phase,
        score: 0,
        maxScore: 100,
      })
    } else if (existing.status !== 'done' && existing.status !== 'failed') {
      map.set(key, {
        ...existing,
        submissionId: prog.submissionId ?? existing.submissionId,
        status: 'running',
        verdict: prog.phase,
      })
    }
  }
  return map
})

const scoreboardRows = computed<BatchScoreboardRow[]>(() => {
  const labels = orderedLabels.value
  const contestants = new Map<string, string>()
  for (const cell of mergedCellMap.value.values()) {
    const fold = cell.contestant.toLowerCase()
    if (!contestants.has(fold)) contestants.set(fold, cell.contestant)
  }
  const rows: Array<Omit<BatchScoreboardRow, 'rank'>> = []
  for (const [cFold, contestant] of contestants.entries()) {
    let totalScore = 0
    const cells: BatchScoreboardCell[] = labels.map((label) => {
      const lFold = label.toLowerCase()
      const key = `${cFold}\x00${lFold}`
      const active = activeProgramMap.value.get(key)
      const entry = mergedCellMap.value.get(key)
      if (!entry) {
        return {
          label,
          present: false,
          status: '',
          verdict: '',
          score: 0,
          maxScore: 0,
        }
      }
      const finished = entry.status === 'done' || entry.status === 'failed'
      if (finished && Number.isFinite(entry.score)) totalScore += entry.score
      return {
        label,
        present: true,
        submissionId: entry.submissionId ?? active?.submissionId,
        status: finished ? entry.status : active ? 'running' : entry.status,
        verdict: entry.verdict,
        score: entry.score,
        maxScore: entry.maxScore,
        active: finished ? undefined : active,
      }
    })
    rows.push({
      contestant,
      totalScore: Math.round(totalScore * 100) / 100,
      cells,
    })
  }
  return computeCompetitionRanks(rows)
})

const unifiedLogRows = computed(() => ledgerRows(logLedger.value))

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
      .filter((g): g is Extract<StagedGroup, { kind: 'loose' }> => g.kind === 'loose')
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
  if (stagedLocalBytes.value + incomingBytes > maxArchiveBytes) {
    errorKind.value = 'upload'
    error.value = 'contest.batch.tooLarge'
    notify(t('contest.batch.tooLarge'), 'error')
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
  if (!props.canCreate || uploading.value || stagedGroups.value.length === 0) return
  if (!uploadQueue.canEnqueue()) {
    notify(t('uploadQueue.capacity'), 'error')
    return
  }
  for (const group of stagedGroups.value) {
    if (group.kind === 'loose') {
      const c = group.contestant.trim()
      if (!c || c.includes('/') || c.includes('\\') || c === '.' || c === '..') {
        errorKind.value = 'upload'
        error.value = 'contest.batch.contestantRequired'
        notify(t('contest.batch.contestantRequired'), 'error')
        return
      }
    }
  }
  if (stagedLocalBytes.value > maxArchiveBytes) {
    errorKind.value = 'upload'
    error.value = 'contest.batch.tooLarge'
    notify(t('contest.batch.tooLarge'), 'error')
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
        logLedger.value = reconcileBatchLogLedger(createBatchLogLedger(), {
          logs: created.logs ?? [],
          activePrograms: created.activePrograms ?? [],
          batchDone: created.status === 'done' || created.status === 'failed',
          hasMore: created.hasMore,
        })
        batch.value = created
        selectedId.value = created.id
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

function normalizeLogs(
  existing: ContestBatchLog[],
  incoming: ContestBatchLog[],
) {
  if (incoming.length === 0) return existing
  const lastCursor = existing.at(-1)?.cursor ?? -1
  if (incoming.every((item) => item.cursor > lastCursor)) {
    existing.push(...incoming)
    return existing
  }
  const byCursor = new Map(existing.map((item) => [item.cursor, item]))
  for (const item of incoming) byCursor.set(item.cursor, item)
  return [...byCursor.values()].sort((a, b) => a.cursor - b.cursor)
}

async function loadNextLogPage() {
  const current = batch.value
  if (
    !current ||
    !current.hasMore ||
    loadingMoreLogs.value ||
    !props.active ||
    document.hidden
  )
    return
  const epoch = selectionEpoch
  const after = current.nextCursor
  loadingMoreLogs.value = true
  request?.abort()
  const controller = new AbortController()
  request = controller
  try {
    const value = await contestApi.batchTest(
      props.contestId,
      current.id,
      after,
      controller.signal,
    )
    if (value.nextCursor <= after && value.hasMore) {
      errorKind.value = 'load'
      error.value = t('contest.batch.invalidLogCursor')
      return
    }
    syncFrom(value, epoch)
  } catch (cause) {
    if (!controller.signal.aborted && epoch === selectionEpoch) {
      errorKind.value = 'load'
      error.value = getApiErrorMessage(cause)
    }
  } finally {
    if (epoch === selectionEpoch) loadingMoreLogs.value = false
  }
}

function syncFrom(value: ContestBatch, epoch: number) {
  if (epoch !== selectionEpoch || value.contestId !== props.contestId) return
  const previous = batch.value?.id === value.id ? batch.value : null
  const previousLogs = previous?.logs ?? []
  const fetchedPage = loadingMoreLogs.value
  const nextCursor = Math.max(previous?.nextCursor ?? 0, value.nextCursor)
  const mergedLogs = normalizeLogs(previousLogs, value.logs ?? [])
  const mergedHasMore =
    previous && previous.nextCursor > value.nextCursor
      ? previous.hasMore
      : value.hasMore
  batch.value = {
    ...value,
    problemLabels: value.problemLabels?.length
      ? value.problemLabels
      : previous?.problemLabels,
    problemProgress: value.problemProgress?.length
      ? value.problemProgress
      : previous?.problemProgress,
    entries: value.entries?.length ? value.entries : previous?.entries,
    nextCursor,
    hasMore: mergedHasMore,
    logs: mergedLogs,
  }
  const baseLedger = previous ? logLedger.value : createBatchLogLedger()
  logLedger.value = reconcileBatchLogLedger(baseLedger, {
    logs: mergedLogs,
    activePrograms: value.activePrograms ?? [],
    batchDone: ['done', 'failed', 'terminated'].includes(value.status),
    hasMore: mergedHasMore,
  })
  if (value.status === 'failed') {
    const snapshot = retrySnapshots.get(value.id)
    if (snapshot && value.contestId === props.contestId)
      stagedGroups.value = snapshot
    retrySnapshots.delete(value.id)
  } else if (value.status === 'done') {
    retrySnapshots.delete(value.id)
  }
  const index = batches.value.findIndex((item) => item.id === value.id)
  if (index >= 0)
    batches.value[index] = { ...batches.value[index]!, ...value, logs: [] }
  void nextTick(() => {
    logPanelRef.value?.syncViewport(fetchedPage)
  })
}

async function loadList(preferredId?: string) {
  const epoch = ++listEpoch
  batchPage.value = 1
  loadingList.value = true
  error.value = ''
  try {
    const result = await contestApi.batchTests(
      props.contestId,
      { page: 1, pageSize: batchPageSize },
    )
    if (epoch !== listEpoch) return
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
    else if (target) await loadBatch(target)
    else batch.value = null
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
    if (
      disposed ||
      epoch !== selectionEpoch ||
      batch.value?.id !== current.id
    ) return
    syncFrom(updated, epoch)
    notify(t('contest.batch.terminated'), 'success')
  } catch (cause) {
    if (
      !disposed &&
      epoch === selectionEpoch &&
      batch.value?.id === current.id
    ) notify(getApiErrorMessage(cause), 'error')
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

function selectViewTab(next: BatchViewTab) {
  activeViewTab.value = next
  if (next === 'logs') {
    void nextTick(() => {
      logPanelRef.value?.syncViewport(true)
    })
  }
}

async function loadBatch(batchId: string) {
  const epoch = ++selectionEpoch
  loadingMoreLogs.value = false
  const switchedBatch = batch.value?.id !== batchId
  if (switchedBatch) {
    batch.value = null
    logLedger.value = createBatchLogLedger()
    activeViewTab.value = 'scoreboard'
  }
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
    if (epoch === selectionEpoch && value.totalSolutions === 0 && value.skippedCount > 0) {
      selectViewTab('logs')
    }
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
    loadingMoreLogs.value ||
    loadingList.value ||
    polling ||
    pollingBlocked
  )
    return
  if (
    current.status === 'done' ||
    current.status === 'failed' ||
    (current.status === 'terminated' && !current.hasMore)
  ) return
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

watch(selectedId, (value, previous) => {
  if (value && value !== previous) {
    pollingBlocked = false
    void loadBatch(value)
  } else if (!value) {
    batch.value = null
    logLedger.value = createBatchLogLedger()
  }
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
    if (!active) {
      request?.abort()
      selectionEpoch++
      loadingBatch.value = false
      loadingMoreLogs.value = false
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
    logLedger.value = createBatchLogLedger()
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
            {{ item.name ? `${item.name} · ` : '' }}{{ item.ownerName ? `${item.ownerName} · ` : '' }}{{ new Date(item.createdAt).toLocaleString() }} ·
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
          {{ loadingMoreBatches ? $t('contest.batch.loading') : $t('contest.batch.loadMoreRuns') }}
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
        @click="errorKind === 'list' ? (hasLoadedList ? loadMoreBatches() : loadList()) : selectedId ? loadBatch(selectedId) : loadList()"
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
        <div v-if="batch.status === 'preparing'" class="preparation-status">
          <span class="run-status is-preparing">{{
            $t('contest.batch.status.preparing')
          }}</span>
          <strong>{{
            $t(`contest.batch.preparation.${batch.preparation?.phase ?? 'waiting'}`)
          }}</strong>
          <span v-if="preparationMetric">
            {{ preparationMetric.current }}<template v-if="preparationMetric.total">
              / {{ preparationMetric.total }}</template>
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
          <span :style="preparationMetric?.percent != null ? { width: `${preparationMetric.percent}%` } : undefined" />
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
        <div v-if="batch.status !== 'preparing' && batch.status !== 'failed'" class="batch-counts">
          <div>
            <strong>{{ batch.remainingContestants }}</strong
            ><span
              >{{ $t('contest.batch.contestantsRemaining') }} /
              {{ batch.totalContestants }}</span
            >
          </div>
          <div>
            <strong>{{ batch.remainingProblems }}</strong
            ><span
              >{{ $t('contest.batch.problemsRemaining') }} /
              {{ batch.totalProblems }}</span
            >
          </div>
          <div>
            <strong>{{ batch.remainingSolutions }}</strong
            ><span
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

      <div
        class="batch-view-tabs"
        role="tablist"
        :aria-label="$t('contest.batch.title')"
      >
        <button
          id="contest-batch-tab-scoreboard"
          type="button"
          role="tab"
          class="batch-view-tab"
          :class="{ 'is-active': activeViewTab === 'scoreboard' }"
          :aria-selected="activeViewTab === 'scoreboard'"
          aria-controls="contest-batch-panel-scoreboard"
          @click="selectViewTab('scoreboard')"
        >
          <span>{{ $t('contest.batch.scoreboard') }}</span>
        </button>
        <button
          id="contest-batch-tab-logs"
          type="button"
          role="tab"
          class="batch-view-tab"
          :class="{ 'is-active': activeViewTab === 'logs' }"
          :aria-selected="activeViewTab === 'logs'"
          aria-controls="contest-batch-panel-logs"
          @click="selectViewTab('logs')"
        >
          <span>{{ $t('contest.batch.completed') }}</span>
        </button>
      </div>

      <section
        v-show="activeViewTab === 'scoreboard'"
        id="contest-batch-panel-scoreboard"
        role="tabpanel"
        aria-labelledby="contest-batch-tab-scoreboard"
        class="batch-scoreboard-panel"
        :aria-label="$t('contest.batch.scoreboard')"
      >
        <BatchScoreboardTable
          :rows="scoreboardRows"
          :labels="orderedLabels"
          :loading="loadingBatch"
        />
      </section>

      <section
        v-show="activeViewTab === 'logs'"
        id="contest-batch-panel-logs"
        role="tabpanel"
        aria-labelledby="contest-batch-tab-logs"
        class="batch-logs-panel"
      >
        <div class="batch-log-heading">
          <h2>{{ $t('contest.batch.completed') }}</h2>
          <span v-if="batch.skippedCount">{{
            $t('contest.batch.skippedCount', { count: batch.skippedCount })
          }}</span>
        </div>
        <BatchJudgingLog
          ref="logPanelRef"
          :rows="unifiedLogRows"
          :loading="loadingBatch"
          :has-more="batch.hasMore"
          :loading-more="loadingMoreLogs"
          :aria-label="$t('contest.batch.completed')"
          @load-more="loadNextLogPage"
        />
      </section>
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
  from { transform: translateX(0); }
  to { transform: translateX(185%); }
}
.preparation-status {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  flex-wrap: wrap;
}
.batch-view-tabs {
  display: flex;
  align-items: center;
  gap: 6px;
  border-bottom: 1px solid var(--border);
}
.batch-view-tab {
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
.batch-view-tab:hover {
  color: var(--text);
  background: var(--surface-muted);
}
.batch-view-tab.is-active {
  color: var(--primary);
  border-bottom-color: var(--primary);
}
.batch-scoreboard-panel,
.batch-logs-panel {
  display: grid;
  gap: 8px;
  min-width: 0;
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
