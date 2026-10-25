import JSZip from 'jszip'

export const ANSWER_PREVIEW_BYTES = 1024
export const ANSWER_FILE_BYTES = 64 * 1024 * 1024
export const ANSWER_TOTAL_BYTES = 128 * 1024 * 1024
export const ANSWER_FILE_COUNT = 1000

export type AnswerDraft = {
  name: string
  text: string
  present: boolean
  file?: File
  preview?: string
}

export function answersReady(drafts: AnswerDraft[]) {
  return drafts.length > 0 && drafts.every((item) => item.present)
}

export function answerFiles(drafts: AnswerDraft[]): File[] {
  if (!answersReady(drafts)) throw new Error('outputAnswers.missing')
  const files = drafts.map(
    (item) => item.file ?? new File([item.text], item.name),
  )
  if (
    files.some((file) => file.size > ANSWER_FILE_BYTES) ||
    files.reduce((size, file) => size + file.size, 0) > ANSWER_TOTAL_BYTES
  )
    throw new Error('outputAnswers.tooLarge')
  return files
}

function validName(name: string) {
  return (
    /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/.test(name) && !name.includes('..')
  )
}

function unzipBounded(
  entry: JSZip.JSZipObject,
  available: number,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const chunks: ArrayBuffer[] = []
    let bytes = 0
    // JSZip exposes this method at runtime; its object declaration omits it.
    const stream = (
      entry as JSZip.JSZipObject & {
        internalStream(type: 'uint8array'): JSZip.JSZipStreamHelper<Uint8Array>
      }
    ).internalStream('uint8array')
    stream.on('data', (chunk: Uint8Array) => {
      bytes += chunk.length
      if (bytes > Math.min(ANSWER_FILE_BYTES, available)) {
        stream.pause()
        reject(new Error('outputAnswers.tooLarge'))
      } else chunks.push(new Uint8Array(chunk).buffer)
    })
    stream.on('error', () => reject(new Error('outputAnswers.invalidZip')))
    stream.on('end', () => resolve(new Blob(chunks)))
    stream.resume()
  })
}

/** Import locally and atomically; retain full bytes separately from previews. */
export async function importAnswerFiles(
  selected: File[],
  current: AnswerDraft[],
): Promise<AnswerDraft[]> {
  const expected = new Set(current.map((item) => item.name))
  const imported = new Map<string, File>()
  let total = 0
  const add = (file: File) => {
    if (
      !validName(file.name) ||
      !expected.has(file.name) ||
      imported.has(file.name)
    )
      throw new Error('outputAnswers.invalidNames')
    total += file.size
    if (file.size > ANSWER_FILE_BYTES || total > ANSWER_TOTAL_BYTES)
      throw new Error('outputAnswers.tooLarge')
    imported.set(file.name, file)
  }
  if (selected.length > ANSWER_FILE_COUNT)
    throw new Error('outputAnswers.tooLarge')
  for (const file of selected) {
    if (expected.has(file.name) || !file.name.toLowerCase().endsWith('.zip')) {
      add(file)
      continue
    }
    if (file.size > ANSWER_TOTAL_BYTES)
      throw new Error('outputAnswers.tooLarge')
    let zip: JSZip
    try {
      zip = await JSZip.loadAsync(await file.arrayBuffer())
    } catch {
      throw new Error('outputAnswers.invalidZip')
    }
    const entries = Object.values(zip.files).filter((item) => !item.dir)
    if (entries.length > ANSWER_FILE_COUNT)
      throw new Error('outputAnswers.tooLarge')
    const zipNames = new Set<string>()
    for (const entry of entries) {
      const name = entry.unsafeOriginalName ?? entry.name
      if (
        !validName(name) ||
        !expected.has(name) ||
        zipNames.has(name) ||
        (Number(entry.unixPermissions) & 0o170000) === 0o120000
      )
        throw new Error('outputAnswers.invalidNames')
      zipNames.add(name)
      const content = await unzipBounded(entry, ANSWER_TOTAL_BYTES - total)
      add(new File([content], name))
    }
    if (zipNames.size !== expected.size)
      throw new Error('outputAnswers.missingZip')
  }
  const next = current.map((item) => ({ ...item }))
  for (const item of next) {
    const file = imported.get(item.name)
    if (!file) continue
    const bytes = await file.slice(0, ANSWER_PREVIEW_BYTES).arrayBuffer()
    let preview = new TextDecoder().decode(bytes, { stream: true })
    while (new TextEncoder().encode(preview).length > ANSWER_PREVIEW_BYTES)
      preview = Array.from(preview).slice(0, -1).join('')
    item.file = file
    item.preview = preview
    item.text = ''
    item.present = true
  }
  // Include retained tabs in the total, rather than just this import batch.
  const ready = next.filter((item) => item.present)
  if (ready.length) answerFiles(ready)
  return next
}

export function answerForm(metadata: object, files: File[]) {
  const form = new FormData()
  form.append('metadata', JSON.stringify(metadata))
  for (const file of files) form.append('answers', file, file.name)
  return form
}
