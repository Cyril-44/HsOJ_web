import { i18n } from '../i18n'
import type { FileContent } from '../../features/file/types'

export const MAX_UPLOAD_JSON_BYTES = 2 * 1024 * 1024
export function assertUploadSize(payload: unknown) {
  if (
    new TextEncoder().encode(JSON.stringify(payload)).length >
    MAX_UPLOAD_JSON_BYTES
  )
    throw new Error(i18n.global.t('files.tooLarge'))
}
export function assertFileContent(payload: {
  content?: unknown
  contentBase64?: unknown
}) {
  const hasText = payload.content !== undefined
  const hasBinary = payload.contentBase64 !== undefined
  if (
    hasText === hasBinary ||
    (hasText && typeof payload.content !== 'string') ||
    (hasBinary && typeof payload.contentBase64 !== 'string')
  ) {
    throw new Error(i18n.global.t('files.exclusiveContent'))
  }
  if (
    typeof payload.contentBase64 === 'string' &&
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(
      payload.contentBase64,
    )
  ) {
    throw new Error(i18n.global.t('files.invalidBase64'))
  }
}
export async function binaryContent(file: File): Promise<FileContent> {
  if (4 * Math.ceil(file.size / 3) > MAX_UPLOAD_JSON_BYTES)
    throw new Error(i18n.global.t('files.tooLarge'))
  const bytes = new Uint8Array(await file.arrayBuffer())
  let binary = ''
  for (let i = 0; i < bytes.length; i += 8192)
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return { contentBase64: btoa(binary) }
}
