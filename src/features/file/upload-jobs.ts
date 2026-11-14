import { computed, ref } from 'vue'
import { getApiErrorMessage } from '../../shared/api/http'
import { resourceGeneration } from '../../shared/files/resources'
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
export type UploadJobState = UploadJobProgress & {
  id: string
  label: string
  fileNames?: string[]
  account: string
  problemSlug?: string
  status: 'waiting' | 'running' | 'error' | 'completed'
  error?: string
}
export function uploadAccountKey(userId: string | undefined) {
  return `${userId ?? ''}:${resourceGeneration.value}`
}
type UploadJob = {
  id: string
  label: string
  fileNames?: string[]
  account: string
  problemSlug?: string
  run: (
    progress: (value: UploadJobProgress) => void,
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
    state.phase = 'waitingServer'
    const current = () =>
      runEpoch === epoch &&
      job.account === account &&
      !controller.signal.aborted
    void Promise.resolve()
      .then(() => {
        if (!current()) return
        return job.run((value) => {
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
          if (current()) state.status = 'completed'
        },
        (error: unknown) => {
          if (current()) {
            state.status = 'error'
            state.error = getApiErrorMessage(error)
          }
        },
      )
      .finally(() => {
        if (active.get(job.id)?.job === job) active.delete(job.id)
        pump()
      })
  }
}
export const uploadQueue = {
  items: computed(() => items.value),
  canEnqueue: () => pending.length + active.size < MAX_PENDING,
  enqueue(job: UploadJob) {
    if (items.value.some((item) => item.id === job.id)) return false
    if (!uploadQueue.canEnqueue()) return false
    while (items.value.length >= MAX_ROWS) {
      const terminal = items.value.findIndex(
        (item) => item.status === 'completed' || item.status === 'error',
      )
      if (terminal < 0) return false
      items.value.splice(terminal, 1)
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
    items.value = []
  },
  dismiss(id: string) {
    items.value = items.value.filter((x) => x.id !== id)
  },
  hasPendingForProblem(slug: string) {
    return items.value.some(
      (item) =>
        item.problemSlug === slug &&
        (item.status === 'waiting' || item.status === 'running'),
    )
  },
}
