import { computed, ref } from 'vue'
import { getApiErrorMessage } from '../../shared/api/http'
import { createIdempotencyKey } from '../../shared/api/http'
import type { DownloadProgressCallback } from './download-stream'

export type DownloadJobStatus =
  | 'waiting'
  | 'downloading'
  | 'completed'
  | 'cancelled'
  | 'error'

export type DownloadJobState = {
  id: string
  filename: string
  account: string
  status: DownloadJobStatus
  loadedBytes: number
  totalBytes?: number
  percent?: number
  bytesPerSecond?: number
  error?: string
}

export class DownloadCancelledError extends Error {
  readonly cancelled = true
  constructor(message = 'Download cancelled') {
    super(message)
    this.name = 'AbortError'
  }
}

export function isDownloadCancelled(error: unknown): boolean {
  if (error instanceof DownloadCancelledError) return true
  if (error instanceof DOMException && error.name === 'AbortError') return true
  if (
    error &&
    typeof error === 'object' &&
    (('cancelled' in error && (error as { cancelled?: unknown }).cancelled === true) ||
      ('name' in error && (error as { name?: unknown }).name === 'AbortError') ||
      ('code' in error && (error as { code?: unknown }).code === 'aborted'))
  )
    return true
  return false
}

export function formatDownloadBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KiB', 'MiB', 'GiB']
  let unit = 0
  let value = bytes
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  return unit === 0 ? `${Math.round(value)} B` : `${value.toFixed(1)} ${units[unit]}`
}

export function formatDownloadSpeed(bytesPerSecond: number): string {
  return `${formatDownloadBytes(bytesPerSecond)}/s`
}

const MAX_ROWS = 40
const items = ref<DownloadJobState[]>([])
const active = new Map<
  string,
  { controller: AbortController; userCancelled: boolean }
>()
let account = ''
let epoch = 0

function isTerminal(status: DownloadJobStatus) {
  return status === 'completed' || status === 'cancelled' || status === 'error'
}

function trimRows() {
  while (items.value.length >= MAX_ROWS) {
    const index = items.value.findIndex((item) => isTerminal(item.status))
    if (index < 0) break
    items.value.splice(index, 1)
  }
}

export type DownloadRunContext = {
  id: string
  signal: AbortSignal
  reportProgress: DownloadProgressCallback
  setFilename: (filename: string) => void
}

export const downloadQueue = {
  items: computed(() => items.value),

  activeCount: computed(
    () =>
      items.value.filter(
        (item) => item.status === 'waiting' || item.status === 'downloading',
      ).length,
  ),

  finishedCount: computed(
    () => items.value.filter((item) => isTerminal(item.status)).length,
  ),

  async run<T>(
    options: { filename: string; signal?: AbortSignal },
    executor: (ctx: DownloadRunContext) => Promise<T>,
  ): Promise<T> {
    trimRows()
    const id = createIdempotencyKey()
    const runAccount = account
    const runEpoch = epoch
    const controller = new AbortController()
    const entry = { controller, userCancelled: false }
    active.set(id, entry)

    const onExternalAbort = () => {
      entry.userCancelled = true
      controller.abort(new DownloadCancelledError())
    }
    if (options.signal?.aborted) onExternalAbort()
    else options.signal?.addEventListener('abort', onExternalAbort, { once: true })

    const state: DownloadJobState = {
      id,
      filename: options.filename || 'download',
      account: runAccount,
      status: 'waiting',
      loadedBytes: 0,
    }
    items.value.push(state)

    const isCurrent = () =>
      runEpoch === epoch && runAccount === account && items.value.some((x) => x.id === id)
    const liveState = () => items.value.find((x) => x.id === id)

    let lastSampleAt = performance.now()
    let lastSampleBytes = 0
    let smoothedSpeed: number | undefined

    const reportProgress: DownloadProgressCallback = (loaded, total) => {
      if (!isCurrent() || controller.signal.aborted) return
      const target = liveState()
      if (!target) return
      target.status = 'downloading'
      target.loadedBytes = Math.max(0, loaded)
      if (total !== undefined && total > 0 && loaded <= total) {
        target.totalBytes = total
        target.percent = Math.min(100, Math.round((loaded / total) * 100))
      } else {
        target.totalBytes = undefined
        target.percent = undefined
      }
      const now = performance.now()
      const dt = now - lastSampleAt
      if (dt >= 250) {
        const deltaBytes = Math.max(0, loaded - lastSampleBytes)
        const instant = (deltaBytes * 1000) / dt
        smoothedSpeed =
          smoothedSpeed === undefined
            ? instant
            : smoothedSpeed * 0.65 + instant * 0.35
        target.bytesPerSecond = smoothedSpeed > 0 ? smoothedSpeed : undefined
        lastSampleAt = now
        lastSampleBytes = loaded
      }
    }

    const setFilename = (filename: string) => {
      const next = filename.trim()
      if (!next || !isCurrent()) return
      const target = liveState()
      if (target) target.filename = next
    }

    try {
      const result = await executor({
        id,
        signal: controller.signal,
        reportProgress,
        setFilename,
      })
      if (isCurrent()) {
        const target = liveState()
        if (target) {
          target.status = 'completed'
          if (target.totalBytes !== undefined && target.totalBytes > 0) {
            target.loadedBytes = Math.max(target.loadedBytes, target.totalBytes)
            target.percent = 100
          } else if (target.loadedBytes > 0) {
            target.totalBytes = target.loadedBytes
            target.percent = 100
          }
          target.bytesPerSecond = undefined
          target.error = undefined
        }
      }
      return result
    } catch (error) {
      if (isCurrent()) {
        const target = liveState()
        if (target) {
          target.bytesPerSecond = undefined
          if (entry.userCancelled || isDownloadCancelled(error)) {
            target.status = 'cancelled'
            target.error = undefined
          } else {
            target.status = 'error'
            target.error = getApiErrorMessage(error)
          }
        }
      }
      if (entry.userCancelled || isDownloadCancelled(error))
        throw new DownloadCancelledError()
      throw error
    } finally {
      options.signal?.removeEventListener('abort', onExternalAbort)
      if (active.get(id) === entry) active.delete(id)
    }
  },

  cancel(id: string) {
    const entry = active.get(id)
    if (!entry) return false
    entry.userCancelled = true
    entry.controller.abort(new DownloadCancelledError())
    const target = items.value.find((item) => item.id === id)
    if (target && !isTerminal(target.status)) {
      target.status = 'cancelled'
      target.bytesPerSecond = undefined
      target.error = undefined
    }
    return true
  },

  dismiss(id: string) {
    const entry = active.get(id)
    if (entry) {
      entry.userCancelled = true
      entry.controller.abort(new DownloadCancelledError())
      active.delete(id)
    }
    items.value = items.value.filter((item) => item.id !== id)
  },

  clearFinished() {
    items.value = items.value.filter((item) => !isTerminal(item.status))
  },

  setAccount(value: string) {
    if (account === value) return
    account = value
    epoch += 1
    for (const entry of active.values()) {
      entry.userCancelled = true
      entry.controller.abort(new DownloadCancelledError())
    }
    active.clear()
    items.value = []
  },
}
