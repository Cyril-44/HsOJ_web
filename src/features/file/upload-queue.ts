import { IMPORT_MAX_BYTES } from './import-hosts'

export const UPLOAD_BATCH_FILES = 500

/** Bound both verification count and request size; retain selection order. */
export function uploadBatches<T>(items: T[], fileOf: (item: T) => File): T[][] {
  const batches: T[][] = []
  let batch: T[] = []
  let bytes = 0
  for (const item of items) {
    const size = fileOf(item).size
    if (size > IMPORT_MAX_BYTES) throw new Error('File exceeds upload limit')
    if (
      batch.length &&
      (bytes + size > IMPORT_MAX_BYTES || batch.length >= UPLOAD_BATCH_FILES)
    ) {
      batches.push(batch)
      batch = []
      bytes = 0
    }
    batch.push(item)
    bytes += size
  }
  if (batch.length) batches.push(batch)
  return batches
}
