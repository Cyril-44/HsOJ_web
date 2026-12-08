import { computed, ref } from 'vue'
import { getApiErrorMessage } from '../../shared/api/http'
import { resourceGeneration } from '../../shared/files/resources'
import { FileRequestError } from './api'
export type UploadJobProgress = {
  phase: string
  percent?: number
  fileIndex?: number
  fileCount?: number
  batchIndex?: number
  batchCount?: number
  bytes?: number
  totalBytes?: number
}
export type UploadConflict = {
  index: number
  existing: {
    id: string
    path: string
    name: string
    kind: 'file' | 'directory'
    size: number
  }
  incoming: {
    path: string
    name: string
    kind: 'file' | 'directory'
    size: number
  }
  canReplace: boolean
}
export type UploadConflictDecision = {
  action: 'replace' | 'rename' | 'discard'
  existingName?: string
  incomingName?: string
}
type UploadChoice = UploadConflictDecision & {
  index: number
  path: string
  existingId: string
}
function isUploadConflict(value: unknown): value is UploadConflict {
  if (!value || typeof value !== 'object') return false
  const conflict = value as UploadConflict
  const entry = (item: unknown, hasId: boolean) => {
    if (!item || typeof item !== 'object') return false
    const candidate = item as UploadConflict['incoming'] & { id?: unknown }
    return (
      typeof candidate.path === 'string' &&
      typeof candidate.name === 'string' &&
      (candidate.kind === 'file' || candidate.kind === 'directory') &&
      Number.isFinite(candidate.size) &&
      (!hasId || typeof candidate.id === 'string')
    )
  }
  return (
    Number.isInteger(conflict.index) &&
    conflict.index >= 0 &&
    entry(conflict.existing, true) &&
    entry(conflict.incoming, false) &&
    typeof conflict.canReplace === 'boolean'
  )
}
export type UploadJobState = UploadJobProgress & {
  id: string
  label: string
  fileNames?: string[]
  account: string
  problemSlug?: string
  status: 'waiting' | 'running' | 'conflict' | 'error' | 'completed'
  error?: string
  conflict?: UploadConflict
}
export function uploadAccountKey(userId: string | undefined) {
  return `${userId ?? ''}:${resourceGeneration.value}`
}
type UploadJob = {
  id: string
  label: string
  fileNames?: string[]
  account: string
  operationId?: string
  problemSlug?: string
  initialPhase?: string
  run: (
    progress: (value: UploadJobProgress) => void,
    signal: AbortSignal,
  ) => Promise<void>
  resolveConflict?: (
    choices: UploadChoice[],
    signal: AbortSignal,
  ) => Promise<void>
}
const MAX_PENDING = 20
const MAX_ROWS = 40
const items = ref<UploadJobState[]>([]),
  pending: UploadJob[] = []
const active = new Map<
  string,
  { job: UploadJob; controller: AbortController }
>()
const choices = new Map<string, UploadChoice[]>()
const jobs = new Map<string, UploadJob>()
const resumeIds = new Set<string>()
const decisionPending = new Set<string>()
let account = '',
  epoch = 0
const MAX_ACTIVE = 3
function pump() {
  while (active.size < MAX_ACTIVE && pending.length) {
    const job = pending.shift()!
    if (job.account !== account) {
      items.value = items.value.filter((x) => x.id !== job.id)
      continue
    }
    const controller = new AbortController(),
      runEpoch = epoch
    active.set(job.id, { job, controller })
    const state = items.value.find((x) => x.id === job.id)!
    state.status = 'running'
    state.phase = job.initialPhase ?? 'waitingServer'
    const current = () =>
      runEpoch === epoch &&
      job.account === account &&
      !controller.signal.aborted
    void Promise.resolve()
      .then(() => {
        if (!current()) return
        return resumeIds.has(job.id)
          ? job.resolveConflict?.(
              [...(choices.get(job.id) ?? [])],
              controller.signal,
            )
          : job.run((value) => {
              if (current()) {
                const newUnit =
                  (value.batchIndex !== undefined &&
                    value.batchIndex !== state.batchIndex) ||
                  (value.fileIndex !== undefined &&
                    value.fileIndex !== state.fileIndex)
                if (newUnit) {
                  delete state.fileIndex
                  delete state.fileCount
                  delete state.batchIndex
                  delete state.batchCount
                  delete state.percent
                  delete state.bytes
                  delete state.totalBytes
                }
                Object.assign(
                  state,
                  Object.fromEntries(
                    Object.entries(value).filter(
                      ([, field]) => field !== undefined,
                    ),
                  ),
                )
              }
            }, controller.signal)
      })
      .then(
        () => {
          if (current()) {
            state.status = 'completed'
            delete state.conflict
            delete state.error
            choices.delete(job.id)
            jobs.delete(job.id)
            resumeIds.delete(job.id)
          }
        },
        (error: unknown) => {
          if (current()) {
            const details =
              error && typeof error === 'object' && 'details' in error
                ? (
                    error as {
                      details?: {
                        operationId?: unknown
                        choiceIndex?: unknown
                        conflict?: UploadConflict
                      }
                    }
                  ).details
                : undefined
            if (
              error instanceof FileRequestError &&
              error.status === 409 &&
              error.code === 'drive_upload_conflict' &&
              Boolean(job.resolveConflict) &&
              isUploadConflict(details?.conflict) &&
              Number.isInteger(details.choiceIndex) &&
              (details.choiceIndex as number) >= 0 &&
              (details.choiceIndex as number) <=
                (choices.get(job.id)?.length ?? 0) &&
              (!job.operationId || details.operationId === job.operationId)
            ) {
              const index = details.choiceIndex as number
              const saved = choices.get(job.id) ?? []
              choices.set(job.id, saved.slice(0, index))
              state.conflict = details.conflict
              state.status = 'conflict'
              state.error = undefined
              resumeIds.add(job.id)
            } else if (
              [404, 410].includes((error as { status?: number })?.status ?? 0)
            ) {
              state.status = 'error'
              delete state.conflict
              choices.delete(job.id)
              resumeIds.delete(job.id)
              jobs.delete(job.id)
              state.error = getApiErrorMessage(error)
            } else if (state.conflict && job.resolveConflict) {
              const saved = choices.get(job.id) ?? []
              choices.set(job.id, saved.slice(0, -1))
              state.status = 'conflict'
              state.error = getApiErrorMessage(error)
            } else {
              state.status = 'error'
              state.error = getApiErrorMessage(error)
              jobs.delete(job.id)
            }
          }
        },
      )
      .finally(() => {
        if (active.get(job.id)?.job === job) active.delete(job.id)
        decisionPending.delete(job.id)
        pump()
      })
  }
}
export const uploadQueue = {
  items: computed(() => items.value),
  canEnqueue: () =>
    pending.length +
      active.size +
      items.value.filter((item) => item.status === 'conflict').length <
    MAX_PENDING,
  enqueue(job: UploadJob) {
    if (items.value.some((item) => item.id === job.id)) return false
    if (!uploadQueue.canEnqueue()) return false
    while (items.value.length >= MAX_ROWS) {
      const terminal = items.value.findIndex(
        (item) => item.status === 'completed' || item.status === 'error',
      )
      if (terminal < 0) return false
      const removedId = items.value[terminal]?.id
      items.value.splice(terminal, 1)
      if (removedId) {
        jobs.delete(removedId)
        choices.delete(removedId)
        resumeIds.delete(removedId)
      }
    }
    items.value.push({
      id: job.id,
      label: job.label,
      fileNames: job.fileNames ? [...job.fileNames] : undefined,
      account: job.account,
      problemSlug: job.problemSlug,
      status: 'waiting',
      phase: 'waiting',
    })
    jobs.set(job.id, job)
    pending.push(job)
    pump()
    return true
  },
  setAccount(value: string) {
    if (account === value) return
    account = value
    epoch++
    for (const { controller } of active.values()) controller.abort()
    active.clear()
    pending.splice(0)
    choices.clear()
    jobs.clear()
    resumeIds.clear()
    decisionPending.clear()
    items.value = []
  },
  dismiss(id: string) {
    choices.delete(id)
    jobs.delete(id)
    resumeIds.delete(id)
    items.value = items.value.filter((x) => x.id !== id)
  },
  resolve(id: string, decision: UploadConflictDecision) {
    const state = items.value.find((item) => item.id === id)
    const job = jobs.get(id)
    if (
      !state ||
      state.status !== 'conflict' ||
      !job?.resolveConflict ||
      decisionPending.has(id)
    )
      return false
    const conflict = state.conflict!
    const saved = choices.get(id) ?? []
    const next = [...saved]
    next[saved.length] = {
      ...decision,
      index: conflict.index,
      path: conflict.existing.path,
      existingId: conflict.existing.id,
    }
    choices.set(id, next)
    state.status = 'waiting'
    state.error = undefined
    resumeIds.add(id)
    decisionPending.add(id)
    pending.push(job)
    pump()
    return true
  },
  hasPendingForProblem(slug: string) {
    return items.value.some(
      (item) =>
        item.problemSlug === slug &&
        (item.status === 'waiting' || item.status === 'running'),
    )
  },
}
