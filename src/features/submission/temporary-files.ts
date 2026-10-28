export type TemporaryUploadedFile = {
  name: string
  fileId: string
  size: number
  preview: string
  truncated: boolean
}
export type TemporaryCaseFiles<
  T extends { name: string; size: number } = File,
> = { name: string; input?: T; answer?: T }
export const TEMPORARY_MAX_BYTES = 128 * 1024 * 1024
export function pairTemporaryFiles<T extends { name: string; size: number }>(
  files: T[],
  previous: TemporaryCaseFiles<T>[] = [],
): TemporaryCaseFiles<T>[] {
  const pairs = new Map(previous.map((item) => [item.name, { ...item }]))
  const seen = new Set<string>()
  for (const file of files) {
    const match = /^(.*)\.(in|out|ans)$/i.exec(file.name)
    if (
      !match?.[1] ||
      !/^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/.test(file.name) ||
      file.name.includes('..') ||
      file.size > 64 * 1024 * 1024
    )
      throw new Error('temporarySubmission.invalidFiles')
    const name = match[1],
      role = match[2]!.toLowerCase() === 'in' ? 'input' : 'answer'
    const key = `${name}:${role}`
    if (seen.has(key)) throw new Error('temporarySubmission.duplicateFiles')
    seen.add(key)
    const pair: TemporaryCaseFiles<T> = pairs.get(name) ?? { name }
    pair[role] = file
    pairs.set(name, pair)
  }
  const result = [...pairs.values()].sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { numeric: true }),
  )
  const bytes = result.reduce(
    (sum, item) => sum + (item.input?.size ?? 0) + (item.answer?.size ?? 0),
    0,
  )
  if (result.length > 500 || bytes > TEMPORARY_MAX_BYTES)
    throw new Error('temporarySubmission.invalidFiles')
  return result
}
export const temporaryFilesReady = <T extends { name: string; size: number }>(
  cases: TemporaryCaseFiles<T>[],
  interactive = false,
) =>
  cases.length > 0 &&
  cases.every((item) => item.input && (interactive || item.answer))
export const isTemporaryData = (name: string) => /\.(in|out|ans)$/i.test(name)
export const isTemporarySource = (name: string) =>
  !isTemporaryData(name) &&
  !/\.(h|hpp)$/i.test(name) &&
  name !== 'checker.cpp' &&
  name !== 'interactor.cpp'
export function mergeTemporaryFiles(
  previous: TemporaryUploadedFile[],
  incoming: TemporaryUploadedFile[],
) {
  const files = new Map(previous.map((item) => [item.name, item]))
  for (const item of incoming) files.set(item.name, item)
  const result = [...files.values()]
  if (
    result.length > 1064 ||
    result.reduce((sum, item) => sum + item.size, 0) > TEMPORARY_MAX_BYTES
  )
    throw new Error('temporarySubmission.invalidFiles')
  pairTemporaryFiles(result.filter((item) => isTemporaryData(item.name)))
  return result
}
