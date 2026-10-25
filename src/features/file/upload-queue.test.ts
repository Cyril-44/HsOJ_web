import { describe, expect, it } from 'vitest'
import { IMPORT_MAX_BYTES } from './import-hosts'
import { uploadBatches } from './upload-queue'

describe('upload batch boundaries', () => {
  it('keeps many small files in one request, preserving selection order', () => {
    const files = Array.from(
      { length: 30 },
      (_, index) => new File(['x'], `${index}.in`),
    )
    expect(uploadBatches(files, (file) => file)).toEqual([files])
  })
  it('splits by aggregate bytes and count, including empty files', () => {
    const files = [IMPORT_MAX_BYTES, 0, 1].map((size) => ({ size }) as File)
    expect(uploadBatches(files, (file) => file)).toEqual([
      files.slice(0, 2),
      files.slice(2),
    ])
    const empty = Array.from({ length: 501 }, () => ({ size: 0 }) as File)
    expect(
      uploadBatches(empty, (file) => file).map((batch) => batch.length),
    ).toEqual([500, 1])
    expect(() =>
      uploadBatches([{ size: IMPORT_MAX_BYTES + 1 } as File], (file) => file),
    ).toThrow()
  })
})
