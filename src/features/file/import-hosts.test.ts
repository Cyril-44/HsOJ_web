import { describe, expect, it } from 'vitest'
import { IMPORT_MAX_BYTES } from './import-hosts'

describe('file import limits', () => {
  it('matches the API import size limit', () => {
    expect(IMPORT_MAX_BYTES).toBe(200 * 1024 * 1024)
  })
})
