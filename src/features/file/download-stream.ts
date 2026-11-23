export type DownloadProgressCallback = (loaded: number, total?: number) => void

export type ReadResponseProgressOptions = {
  signal?: AbortSignal
  checkSession?: () => void
  onActivity?: () => void
  throttleMs?: number
}

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) {
    const reason = signal.reason
    if (reason instanceof Error) throw reason
    throw new DOMException('Download aborted', 'AbortError')
  }
}

export function parseResponseTotalBytes(response: Response): number | undefined {
  const encoding = response.headers.get('content-encoding')?.trim().toLowerCase()
  if (encoding && encoding !== 'identity') return undefined
  const raw = response.headers.get('content-length')?.trim()
  if (!raw || !/^\d+$/.test(raw)) return undefined
  const parsed = Number(raw)
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : undefined
}

export async function readResponseBytesWithProgress(
  response: Response,
  onProgress?: DownloadProgressCallback,
  options: ReadResponseProgressOptions = {},
): Promise<Uint8Array<ArrayBuffer>> {
  const total = parseResponseTotalBytes(response)
  throwIfAborted(options.signal)
  options.checkSession?.()

  if (response.status === 204) {
    onProgress?.(0, 0)
    return new Uint8Array(new ArrayBuffer(0))
  }

  onProgress?.(0, total)

  if (!response.body || typeof response.body.getReader !== 'function') {
    const buffer = await response.arrayBuffer()
    throwIfAborted(options.signal)
    options.checkSession?.()
    options.onActivity?.()
    const bytes = new Uint8Array(new ArrayBuffer(buffer.byteLength))
    bytes.set(new Uint8Array(buffer))
    onProgress?.(bytes.byteLength, total ?? bytes.byteLength)
    return bytes
  }

  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  const throttleMs = options.throttleMs ?? 50
  let loaded = 0
  let lastEmit = -Infinity
  let overflowed = false
  let trailingTimer: ReturnType<typeof setTimeout> | undefined

  const emitProgress = () => {
    if (trailingTimer !== undefined) {
      clearTimeout(trailingTimer)
      trailingTimer = undefined
    }
    lastEmit = performance.now()
    onProgress?.(loaded, overflowed ? undefined : total)
  }

  const abortReader = () => {
    if (trailingTimer !== undefined) {
      clearTimeout(trailingTimer)
      trailingTimer = undefined
    }
    void reader.cancel().catch(() => undefined)
  }
  options.signal?.addEventListener('abort', abortReader, { once: true })

  try {
    for (;;) {
      throwIfAborted(options.signal)
      options.checkSession?.()
      const { done, value } = await reader.read()
      if (done) break
      if (!value || value.byteLength === 0) continue
      chunks.push(value)
      loaded += value.byteLength
      if (total !== undefined && loaded > total) overflowed = true
      options.onActivity?.()
      const elapsed = performance.now() - lastEmit
      if (elapsed >= throttleMs) {
        emitProgress()
      } else if (trailingTimer === undefined) {
        trailingTimer = setTimeout(() => {
          trailingTimer = undefined
          if (!options.signal?.aborted) emitProgress()
        }, Math.max(0, throttleMs - elapsed))
      }
    }
    if (trailingTimer !== undefined) {
      clearTimeout(trailingTimer)
      trailingTimer = undefined
    }
    throwIfAborted(options.signal)
    options.checkSession?.()
    const finalTotal =
      !overflowed && total !== undefined && loaded <= total ? total : loaded
    onProgress?.(loaded, finalTotal)
  } catch (error) {
    if (trailingTimer !== undefined) {
      clearTimeout(trailingTimer)
      trailingTimer = undefined
    }
    await reader.cancel().catch(() => undefined)
    throw error
  } finally {
    if (trailingTimer !== undefined) {
      clearTimeout(trailingTimer)
      trailingTimer = undefined
    }
    options.signal?.removeEventListener('abort', abortReader)
    reader.releaseLock()
  }

  const combined = new Uint8Array(new ArrayBuffer(loaded))
  let offset = 0
  for (const chunk of chunks) {
    combined.set(chunk, offset)
    offset += chunk.byteLength
  }
  return combined
}

export async function readResponseBlobWithProgress(
  response: Response,
  onProgress?: DownloadProgressCallback,
  options: ReadResponseProgressOptions = {},
): Promise<Blob> {
  const bytes = await readResponseBytesWithProgress(response, onProgress, options)
  const contentType =
    response.headers.get('content-type') || 'application/octet-stream'
  return new Blob([bytes], { type: contentType })
}
