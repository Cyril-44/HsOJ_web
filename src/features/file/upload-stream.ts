import {
  apiBaseUrl,
  createIdempotencyKey,
  getValidAccessToken,
} from '../../shared/api/http'
import { resolveRecaptchaHeaders } from '../../shared/api/recaptcha'
export type UploadProgressEvent = {
  phase:
    | 'queued'
    | 'receiving'
    | 'downloading'
    | 'saving'
    | 'committing'
    | 'progressUnavailable'
  fileIndex?: number
  fileCount?: number
  bytes?: number
  totalBytes?: number
}
export type UploadClientProgressEvent =
  | UploadProgressEvent
  | {
      phase: 'uploading'
      fileIndex?: number
      fileCount?: number
      bytes?: number
      totalBytes?: number
    }

export async function subscribeUploadStream(
  uploadId: string,
  onProgress: (event: UploadProgressEvent) => void,
  signal?: AbortSignal,
) {
  try {
    return await openUploadStream(uploadId, onProgress, signal, () =>
      onProgress({ phase: 'progressUnavailable' }),
    )
  } catch {
    signal?.throwIfAborted()
    onProgress({ phase: 'progressUnavailable' })
    return () => undefined
  }
}

export async function openUploadStream(
  uploadId: string,
  onProgress: (event: UploadProgressEvent) => void,
  signal?: AbortSignal,
  onDisconnect?: () => void,
) {
  signal?.throwIfAborted()
  const token = await getValidAccessToken()
  if (!token) throw new Error('Login is required')
  signal?.throwIfAborted()
  const controller = new AbortController()
  const abort = () => controller.abort()
  signal?.addEventListener('abort', abort, { once: true })
  if (signal?.aborted) abort()
  const timer = setTimeout(abort, 10_000)
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
  try {
    const streamPath = `/uploads/${encodeURIComponent(uploadId)}/events`
    const { headers: captcha } = await resolveRecaptchaHeaders(
      streamPath,
      'GET',
    )
    const response = await fetch(`${apiBaseUrl}${streamPath}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'text/event-stream',
        ...captcha,
      },
      credentials: 'include',
      cache: 'no-store',
      signal: controller.signal,
    })
    if (
      !response.ok ||
      !response.body ||
      !response.headers
        .get('content-type')
        ?.toLowerCase()
        .includes('text/event-stream')
    )
      throw new Error(`Upload progress stream failed (${response.status})`)
    reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    let opened = false
    await new Promise<void>((resolve, reject) => {
      const consume = async () => {
        try {
          while (!controller.signal.aborted) {
            const { value, done } = await reader!.read()
            if (done)
              throw new Error(
                'Upload progress stream closed before subscription',
              )
            buffer += decoder.decode(value, { stream: true })
            buffer = buffer.replace(/\r\n/g, '\n')
            let boundary = buffer.indexOf('\n\n')
            while (boundary >= 0) {
              const block = buffer.slice(0, boundary)
              buffer = buffer.slice(boundary + 2)
              const event = block.match(/^event:\s*(.+)$/m)?.[1]
              const data = block.match(/^data:\s*(.*)$/m)?.[1] ?? '{}'
              if (event === 'stream.open') {
                opened = true
                clearTimeout(timer)
                resolve()
              }
              if (event === 'upload.progress') {
                try {
                  onProgress(JSON.parse(data) as UploadProgressEvent)
                } catch {
                  /* Ignore malformed events. */
                }
              }
              boundary = buffer.indexOf('\n\n')
            }
          }
          if (!controller.signal.aborted)
            reject(new Error('Upload progress stream closed'))
        } catch (error) {
          if (opened && !signal?.aborted) onDisconnect?.()
          else reject(error)
        }
      }
      void consume()
    })
    return () => {
      controller.abort()
      signal?.removeEventListener('abort', abort)
      if (reader) void reader.cancel().catch(() => undefined)
    }
  } catch (error) {
    clearTimeout(timer)
    controller.abort()
    if (reader) void reader.cancel().catch(() => undefined)
    signal?.removeEventListener('abort', abort)
    throw error
  }
}

export function createUploadId() {
  return createIdempotencyKey()
}

export function toUploadJobProgress(
  event: UploadProgressEvent | UploadClientProgressEvent,
) {
  return {
    phase: event.phase,
    ...(event.bytes !== undefined && event.totalBytes
      ? {
          percent: Math.floor((event.bytes / event.totalBytes) * 100),
        }
      : {}),
    ...(event.bytes !== undefined ? { bytes: event.bytes } : {}),
    ...(event.totalBytes !== undefined ? { totalBytes: event.totalBytes } : {}),
    ...(event.fileIndex !== undefined ? { fileIndex: event.fileIndex } : {}),
    ...(event.fileCount !== undefined ? { fileCount: event.fileCount } : {}),
  }
}

export async function withUploadProgressStream<T>(
  uploadId: string | undefined,
  onProgress:
    | ((event: UploadProgressEvent | UploadClientProgressEvent) => void)
    | undefined,
  signal: AbortSignal | undefined,
  run: () => Promise<T>,
): Promise<T> {
  const stopStream =
    uploadId && onProgress
      ? await subscribeUploadStream(uploadId, onProgress, signal)
      : undefined
  try {
    return await run()
  } finally {
    stopStream?.()
  }
}
