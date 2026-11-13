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
  run: (
    progress: (value: UploadJobProgress) => void,
    signal: AbortSignal,
  ) => Promise<void>
}
const MAX_PENDING = 20
const MAX_ROWS = 40
const items = ref<UploadJobState[]>([]),
  pending: UploadJob[] = []
let active: { job: UploadJob; controller: AbortController } | null = null,
  account = '',
  epoch = 0
function pump() {
  if (active || !pending.length) return
  const job = pending.shift()!
  if (job.account !== account) {
    items.value = items.value.filter((x) => x.id !== job.id)
    pump()
    return
  }
  const controller = new AbortController(),
    runEpoch = epoch
  active = { job, controller }
  const state = items.value.find((x) => x.id === job.id)!
  state.status = 'running'
  state.phase = 'waitingServer'
  const current = () =>
    runEpoch === epoch && job.account === account && !controller.signal.aborted
  void job
    .run((value) => {
      if (current()) {
        const newUnit =
          (value.batchIndex !== undefined &&
            value.batchIndex !== state.batchIndex) ||
          (value.fileIndex !== undefined && value.fileIndex !== state.fileIndex)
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
            Object.entries(value).filter(([, field]) => field !== undefined),
          ),
        )
      }
    }, controller.signal)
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
      if (active?.job === job) active = null
      pump()
    })
}
export const uploadQueue = {
  items: computed(() => items.value),
  canEnqueue: () => pending.length + (active ? 1 : 0) < MAX_PENDING,
  enqueue(job: UploadJob) {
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
    active?.controller.abort()
    active = null
    pending.splice(0)
    items.value = []
  },
  dismiss(id: string) {
    items.value = items.value.filter((x) => x.id !== id)
  },
}
