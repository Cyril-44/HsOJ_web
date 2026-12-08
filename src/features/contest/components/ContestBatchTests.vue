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
import VerdictBadge from '../../../shared/components/VerdictBadge.vue'
import { formatScore } from '../../../shared/format/score'
import { getApiErrorMessage } from '../../../shared/api/http'
import { notify } from '../../../shared/notifications/notifications'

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
    active: boolean
    canCreate: boolean
    problems?: ContestProblem[]
  }>(),
  {
    problems: () => [],
  },
)
const emit = defineEmits<{ viewStatistics: [batchId: string] }>()
const { t } = useI18n()
const auth = useAuthStore()
const maxArchiveBytes = 32 * 1024 * 1024
const rowHeight = 38
type BatchViewTab = 'scoreboard' | 'logs'
const activeViewTab = ref<BatchViewTab>('scoreboard')
const batches = ref<ContestBatch[]>([])
const selectedId = ref('')
const batch = ref<ContestBatch | null>(null)
const stagedGroups = ref<StagedGroup[]>([])
const retrySnapshots = new Map<string, StagedGroup[]>()
let stagedSeq = 0
const logPanel = ref<HTMLElement | null>(null)
const loadingList = ref(true)
const hasLoadedList = ref(false)
const loadingBatch = ref(false)
const loadingMoreLogs = ref(false)
const uploading = ref(false)
const error = ref('')
const errorKind = ref<'load' | 'list' | 'upload'>('load')
const logScrollTop = ref(0)
const logViewportHeight = ref(400)
let listEpoch = 0
let selectionEpoch = 0
let request: AbortController | null = null
let pollTimer = 0
let stickToBottom = true
let polling = false
let pollingBlocked = false
let suppressEdgeFetch = false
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
    { phase: string; completed: number; total: number }
  >()
  for (const p of batch.value?.activePrograms ?? []) {
    map.set(`${p.contestant.toLowerCase()}\x00${p.label.toLowerCase()}`, {
      phase: p.phase,
      completed: p.completed,
      total: p.total,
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
    const cName = canonicalContestant.get(cFold) ?? entry.contestant
    if (!canonicalContestant.has(cFold)) canonicalContestant.set(cFold, cName)
    const lName = canonicalLabel.get(lFold) ?? entry.label
    map.set(`${cFold}\x00${lFold}`, {
      ...entry,
      contestant: cName,
      label: lName,
    })
  }

  for (const entry of current?.entries ?? []) upsert(entry)
  for (const item of current?.logs ?? []) {
    if (item.kind !== 'result') continue
    upsert({
      contestant: item.contestant,
      label: item.label,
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
        status: 'running',
        verdict: prog.phase,
        score: 0,
        maxScore: 100,
      })
    } else if (existing.status !== 'done' && existing.status !== 'failed') {
      map.set(key, { ...existing, status: 'running', verdict: prog.phase })
    }
  }
  return map
})

type ScoreboardCell = {
  label: string
  present: boolean
  status: string
  verdict: string
  score: number
  maxScore: number
  active?: { phase: string; completed: number; total: number }
}

type ScoreboardRow = {
  rank: number
  contestant: string
  totalScore: number
  cells: ScoreboardCell[]
}

const scoreboardRows = computed<ScoreboardRow[]>(() => {
  const labels = orderedLabels.value
  const contestants = new Map<string, string>()
  for (const cell of mergedCellMap.value.values()) {
    const fold = cell.contestant.toLowerCase()
    if (!contestants.has(fold)) contestants.set(fold, cell.contestant)
  }
  const rows: ScoreboardRow[] = []
  for (const [cFold, contestant] of contestants.entries()) {
    let totalScore = 0
    const cells: ScoreboardCell[] = labels.map((label) => {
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
        status: finished ? entry.status : active ? 'running' : entry.status,
        verdict: entry.verdict,
        score: entry.score,
        maxScore: entry.maxScore,
        active: finished ? undefined : active,
      }
    })
    rows.push({
      rank: 0,
      contestant,
      totalScore: Math.round(totalScore * 100) / 100,
      cells,
    })
  }
  rows.sort((a, b) => {
    if (Math.abs(a.totalScore - b.totalScore) > 1e-9)
      return b.totalScore - a.totalScore
    return a.contestant.toLowerCase().localeCompare(b.contestant.toLowerCase())
  })
  for (let i = 0; i < rows.length; i++) {
    const prev = i > 0 ? rows[i - 1] : undefined
    rows[i]!.rank =
      prev && Math.abs(prev.totalScore - rows[i]!.totalScore) <= 1e-9
        ? prev.rank
        : i + 1
  }
  return rows
})

function scoreTone(score: number, maxScore: number) {
  if (!Number.isFinite(score) || !Number.isFinite(maxScore) || maxScore <= 0)
    return 'neutral'
  if (score >= maxScore) return 'full'
  if (score > 0) return 'partial'
  return 'zero'
}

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

const visibleLogs = computed(() => {
  const logs = batch.value?.logs ?? []
  const start = Math.max(0, Math.floor(logScrollTop.value / rowHeight) - 5)
  const end = Math.min(
    logs.length,
    start + Math.ceil(logViewportHeight.value / rowHeight) + 12,
  )
  return {
    items: logs.slice(start, end),
    before: start * rowHeight,
    after: Math.max(0, (logs.length - end) * rowHeight),
  }
})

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

function onLogScroll() {
  const panel = logPanel.value
  if (!panel) return
  logScrollTop.value = panel.scrollTop
  logViewportHeight.value = panel.clientHeight
  stickToBottom = panel.scrollHeight - panel.scrollTop - panel.clientHeight < 72
  if (suppressEdgeFetch) {
    suppressEdgeFetch = false
    return
  }
  const current = batch.value
  if (
    current?.hasMore &&
    !loadingMoreLogs.value &&
    panel.scrollHeight - panel.scrollTop - panel.clientHeight < 180
  )
    void loadNextLogPage()
}

function syncFrom(value: ContestBatch, epoch: number) {
  if (epoch !== selectionEpoch || value.contestId !== props.contestId) return
  const panel = logPanel.value
  stickToBottom =
    !panel || panel.scrollHeight - panel.scrollTop - panel.clientHeight < 72
  const previous = batch.value?.id === value.id ? batch.value : null
  const previousLogs = previous?.logs ?? []
  const previousLogCount = previousLogs.length
  const fetchedPage = loadingMoreLogs.value
  const shouldFollow = stickToBottom
  const nextCursor = Math.max(previous?.nextCursor ?? 0, value.nextCursor)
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
    hasMore:
      previous && previous.nextCursor > value.nextCursor
        ? previous.hasMore
        : value.hasMore,
    logs: normalizeLogs(previousLogs, value.logs ?? []),
  }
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
    const current = batch.value
    const panel = logPanel.value
    if (
      shouldFollow &&
      current &&
      panel &&
      current.logs.length !== previousLogCount
    ) {
      if (fetchedPage) suppressEdgeFetch = true
      panel.scrollTop = panel.scrollHeight
      logScrollTop.value = panel.scrollTop
      logViewportHeight.value = panel.clientHeight
    }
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

function selectViewTab(next: BatchViewTab) {
  activeViewTab.value = next
  if (next === 'logs') {
    void nextTick(() => {
      const panel = logPanel.value
      if (panel) {
        logViewportHeight.value = panel.clientHeight || 400
        logScrollTop.value = panel.scrollTop
      }
    })
  }
}

async function loadBatch(batchId: string) {
  const epoch = ++selectionEpoch
  logScrollTop.value = 0
  loadingMoreLogs.value = false
  const switchedBatch = batch.value?.id !== batchId
  if (switchedBatch) {
    batch.value = null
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
  if (current.status === 'done' || current.status === 'failed') return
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
  } else if (!value) batch.value = null
})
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
            {{ item.ownerName ? `${item.ownerName} · ` : '' }}{{ new Date(item.createdAt).toLocaleString() }} ·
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

      <section
        v-if="batch.status !== 'preparing' && batch.status !== 'failed' && batch.activePrograms.length"
        class="active-programs"
        :aria-label="$t('contest.batch.activePrograms')"
      >
        <h3>{{ $t('contest.batch.activePrograms') }}</h3>
        <div class="active-programs-list">
          <div
            v-for="(program, index) in batch.activePrograms"
            :key="`${program.contestant}-${program.label}-${index}`"
            class="active-program"
          >
            <span
              class="batch-spinner"
              :class="
                program.phase === 'compiling' ? 'is-compiling' : 'is-judging'
              "
              aria-hidden="true"
            />
            <strong>{{ program.contestant }}</strong>
            <span class="batch-label">{{ program.label }}</span>
            <span
              class="program-phase"
              :class="
                program.phase === 'compiling' ? 'is-compiling' : 'is-judging'
              "
              >{{
                program.phase === 'compiling'
                  ? $t('contest.batch.phase.compiling')
                  : $t('contest.batch.phase.judging')
              }}</span
            >
            <span
              class="program-count"
              role="progressbar"
              :aria-valuenow="program.completed"
              aria-valuemin="0"
              :aria-valuemax="Math.max(1, program.total)"
              :aria-label="
                $t('contest.batch.programProgress', {
                  contestant: program.contestant,
                  label: program.label,
                  completed: program.completed,
                  total: program.total,
                })
              "
              >{{ program.completed }}/{{ program.total }}</span
            >
          </div>
        </div>
      </section>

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
        <p v-if="scoreboardRows.length === 0" class="empty-state">
          {{
            loadingBatch
              ? $t('contest.batch.loading')
              : $t('contest.batch.noLogs')
          }}
        </p>
        <div v-else class="batch-scoreboard-scroll" tabindex="0">
          <table class="batch-scoreboard-table">
            <thead>
              <tr>
                <th class="col-rank">#</th>
                <th>{{ $t('contest.batch.contestantCode') }}</th>
                <th class="col-total">{{ $t('contest.batch.totalScore') }}</th>
                <th v-for="label in orderedLabels" :key="label">
                  {{ label }}
                </th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in scoreboardRows" :key="row.contestant">
                <td class="col-rank">{{ row.rank }}</td>
                <th scope="row" class="col-contestant">{{ row.contestant }}</th>
                <td class="col-total">
                  <strong>{{ formatScore(row.totalScore) }}</strong>
                </td>
                <td v-for="cell in row.cells" :key="cell.label">
                  <span v-if="!cell.present" class="muted">—</span>
                  <div v-else-if="cell.active" class="board-cell-running">
                    <span
                      class="batch-spinner"
                      :class="
                        cell.active.phase === 'compiling'
                          ? 'is-compiling'
                          : 'is-judging'
                      "
                      aria-hidden="true"
                    />
                    <span
                      class="board-phase"
                      :class="
                        cell.active.phase === 'compiling'
                          ? 'is-compiling'
                          : 'is-judging'
                      "
                    >
                      {{
                        cell.active.phase === 'compiling'
                          ? $t('contest.batch.phase.compiling')
                          : $t('contest.batch.phase.judging')
                      }}
                    </span>
                    <span class="program-count"
                      >{{ cell.active.completed }}/{{ cell.active.total }}</span
                    >
                  </div>
                  <VerdictBadge
                    v-else-if="
                      cell.status === 'queued' || cell.status === 'running'
                    "
                    size="sm"
                    :status="cell.status"
                    :verdict="cell.status"
                  />
                  <div v-else class="board-cell-done">
                    <VerdictBadge
                      size="sm"
                      :status="cell.status"
                      :verdict="cell.verdict"
                    />
                    <strong
                      class="board-score"
                      :class="`board-score--${scoreTone(cell.score, cell.maxScore)}`"
                      >{{ formatScore(cell.score)
                      }}<small v-if="cell.maxScore > 0">
                        / {{ formatScore(cell.maxScore) }}</small
                      ></strong
                    >
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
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
        <div
          ref="logPanel"
          class="batch-log"
          role="log"
          tabindex="0"
          :aria-label="$t('contest.batch.completed')"
          aria-live="polite"
          @scroll="onLogScroll"
        >
          <p v-if="batch.logs.length === 0" class="empty-state">
            {{
              loadingBatch
                ? $t('contest.batch.loading')
                : $t('contest.batch.noLogs')
            }}
          </p>
          <div
            v-if="visibleLogs.before"
            class="log-spacer"
            :style="{ height: `${visibleLogs.before}px` }"
            aria-hidden="true"
          />
          <div
            v-for="item in visibleLogs.items"
            :key="item.cursor"
            class="batch-log-row"
            :class="{ 'is-skipped': item.kind === 'skipped' }"
          >
            <time>{{
              new Date(item.finishedAt).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
                hour12: false,
              })
            }}</time>
            <template v-if="item.kind === 'skipped'">
              <strong class="batch-skip-label">{{
                $t('contest.batch.skipped')
              }}</strong>
              <span class="batch-skip-reason">{{
                $t(
                  `contest.batch.skipReason.${item.reason ?? 'invalid_layout'}`,
                )
              }}</span>
              <span class="batch-skip-path" :title="item.path">{{
                item.path
              }}</span>
            </template>
            <template v-else>
              <strong class="contestant-name">{{ item.contestant }}</strong>
              <span class="batch-label">{{ item.label }}</span>
              <span class="batch-result-status">
                <span
                  class="batch-verdict"
                  :class="`verdict-${item.verdict.toLowerCase().replace(/[^a-z0-9_-]/g, '-')}`"
                  >{{ item.verdict }}</span
                >
                <span class="batch-score"
                  >{{ item.score }} / {{ item.maxScore }}</span
                >
              </span>
            </template>
          </div>
          <div
            class="log-spacer"
            :style="{ height: `${visibleLogs.after}px` }"
            aria-hidden="true"
          />
        </div>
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
  padding: 3px 8px;
  border-radius: 4px;
  background: var(--surface);
  font-size: 0.78rem !important;
}
.run-status.is-queued {
  color: var(--muted);
}
.run-status.is-running {
  color: light-dark(#0284c7, #38bdf8);
}
.run-status.is-preparing {
  color: light-dark(#0284c7, #38bdf8);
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
.batch-scoreboard-scroll {
  overflow-x: auto;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--surface);
  overscroll-behavior-inline: contain;
}
.batch-scoreboard-table {
  width: max-content;
  min-width: 100%;
  border-collapse: collapse;
  font-size: 0.84rem;
}
.batch-scoreboard-table th,
.batch-scoreboard-table td {
  padding: 8px 10px;
  border-bottom: 1px solid var(--border);
  text-align: left;
  white-space: nowrap;
}
.batch-scoreboard-table tbody tr:last-child th,
.batch-scoreboard-table tbody tr:last-child td {
  border-bottom: 0;
}
.batch-scoreboard-table thead th {
  color: var(--muted);
  font-weight: 600;
  background: color-mix(in srgb, var(--muted) 5%, var(--surface));
}
.col-rank,
.col-total {
  font-variant-numeric: tabular-nums;
}
.col-contestant {
  font-weight: 600;
}
.board-cell-running {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 0.78rem;
}
.board-cell-done {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.board-score {
  font-variant-numeric: tabular-nums;
}
.board-score small {
  color: var(--muted);
  font-weight: 500;
}
.board-score--full {
  color: #2f9e6e;
}
.board-score--partial {
  color: #b8860b;
}
.board-score--zero {
  color: var(--danger, #dc2626);
}
.active-programs {
  display: grid;
  gap: 8px;
  padding: 10px 12px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--surface);
}
.active-programs h3 {
  margin: 0;
  font-size: 0.88rem;
}
.active-programs-list {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.active-program {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 5px 10px;
  border: 1px solid var(--border);
  border-radius: 999px;
  background: var(--surface-muted);
  font-size: 0.82rem;
  white-space: nowrap;
}
.batch-spinner {
  width: 13px;
  height: 13px;
  border: 2px solid color-mix(in srgb, currentColor 25%, transparent);
  border-top-color: currentColor;
  border-radius: 50%;
  animation: batch-spin 0.8s linear infinite;
  flex: none;
}
.batch-spinner.is-compiling {
  color: #d97706;
}
.batch-spinner.is-judging {
  color: light-dark(#0284c7, #38bdf8);
}
@keyframes batch-spin {
  to {
    transform: rotate(360deg);
  }
}
@media (prefers-reduced-motion: reduce) {
  .batch-spinner {
    animation: none;
  }
}
.program-phase,
.board-phase {
  font-weight: 650;
}
.program-phase.is-compiling,
.board-phase.is-compiling {
  color: #d97706;
}
.program-phase.is-judging,
.board-phase.is-judging {
  color: light-dark(#0284c7, #38bdf8);
}
.program-count {
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}
.log-spacer {
  width: 1px;
  pointer-events: none;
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
  grid-template-columns: 78px minmax(110px, 160px) minmax(110px, 170px) minmax(
      180px,
      1fr
    );
  align-items: center;
  gap: 12px;
  box-sizing: border-box;
  height: 38px;
  min-height: 38px;
  overflow: hidden;
  padding: 5px 12px;
  border-bottom: 1px solid var(--border);
  font-size: 0.85rem;
}
.batch-log-row:last-child {
  border-bottom: 0;
}
.batch-log-row.is-skipped {
  background: color-mix(in srgb, var(--muted) 5%, var(--surface));
}
.batch-skip-label,
.batch-skip-reason,
.batch-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.batch-skip-label {
  color: var(--muted);
}
.batch-skip-reason {
  color: var(--muted);
}
.batch-skip-path {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: var(--font-mono, monospace);
  font-size: 0.78rem;
}
.batch-result-status {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  justify-self: start;
  min-width: 0;
  white-space: nowrap;
}
.batch-log-row time,
.batch-score {
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}
.batch-log-row time {
  white-space: nowrap;
  font-size: 0.75rem;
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
  .batch-log-row,
  .batch-log-row.is-skipped {
    grid-template-columns: 54px minmax(52px, 0.75fr) minmax(56px, 0.85fr) minmax(
        86px,
        1.4fr
      );
    gap: 6px;
    padding-inline: 7px;
    font-size: 0.72rem;
  }
  .batch-result-status {
    gap: 6px;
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
