import { describe, expect, it } from 'vitest'
import {
  NIL_UUID,
  isValidTimestamp,
  isValidUserId,
  resolveProblemLastModified,
} from './last-modified'

const OWNER_ID = '00000000-0000-4000-8000-000000000001'
const REV_EDITOR_ID = '00000000-0000-4000-8000-000000000002'
const META_EDITOR_ID = '00000000-0000-4000-8000-000000000003'

describe('problem last-modified resolver', () => {
  it('filters invalid user IDs and zero timestamps', () => {
    expect(isValidUserId(undefined)).toBe(false)
    expect(isValidUserId(null)).toBe(false)
    expect(isValidUserId('')).toBe(false)
    expect(isValidUserId('null')).toBe(false)
    expect(isValidUserId(NIL_UUID)).toBe(false)
    expect(isValidUserId(OWNER_ID)).toBe(true)

    expect(isValidTimestamp(undefined)).toBe(false)
    expect(isValidTimestamp(null)).toBe(false)
    expect(isValidTimestamp('0001-01-01T00:00:00Z')).toBe(false)
    expect(isValidTimestamp('not-a-date')).toBe(false)
    expect(isValidTimestamp('2026-11-25T12:00:00Z')).toBe(true)
  })

  it('falls back to revision creator when metadata has nil UUID or zero time', () => {
    expect(
      resolveProblemLastModified({
        ownerId: OWNER_ID,
        createdAt: '2026-11-20T00:00:00Z',
        updatedAt: '2026-11-22T08:00:00Z',
        metaUpdatedBy: NIL_UUID,
        metaUpdatedAt: '0001-01-01T00:00:00Z',
        currentRevision: {
          createdBy: REV_EDITOR_ID,
          createdAt: '2026-11-22T08:00:00Z',
        } as never,
      }),
    ).toEqual({
      userId: REV_EDITOR_ID,
      at: '2026-11-22T08:00:00Z',
    })
  })

  it('handles literal "null" or missing metaUpdatedBy by falling back to owner when revision creator is missing', () => {
    expect(
      resolveProblemLastModified({
        ownerId: OWNER_ID,
        createdAt: '2026-11-20T00:00:00Z',
        updatedAt: '2026-11-21T09:30:00Z',
        metaUpdatedBy: 'null',
        metaUpdatedAt: undefined,
        currentRevision: {
          createdBy: NIL_UUID,
          createdAt: '0001-01-01T00:00:00Z',
        } as never,
      }),
    ).toEqual({
      userId: OWNER_ID,
      at: '2026-11-21T09:30:00Z',
    })
  })

  it('picks whichever of metadata edit and revision edit is newer', () => {
    expect(
      resolveProblemLastModified({
        ownerId: OWNER_ID,
        createdAt: '2026-11-20T00:00:00Z',
        updatedAt: '2026-11-24T10:00:00Z',
        metaUpdatedBy: META_EDITOR_ID,
        metaUpdatedAt: '2026-11-24T10:00:00Z',
        currentRevision: {
          createdBy: REV_EDITOR_ID,
          createdAt: '2026-11-22T08:00:00Z',
        } as never,
      }),
    ).toEqual({
      userId: META_EDITOR_ID,
      at: '2026-11-24T10:00:00Z',
    })

    expect(
      resolveProblemLastModified({
        ownerId: OWNER_ID,
        createdAt: '2026-11-20T00:00:00Z',
        updatedAt: '2026-11-25T10:00:00Z',
        metaUpdatedBy: META_EDITOR_ID,
        metaUpdatedAt: '2026-11-24T10:00:00Z',
        currentRevision: {
          createdBy: REV_EDITOR_ID,
          createdAt: '2026-11-25T10:00:00Z',
        } as never,
      }),
    ).toEqual({
      userId: REV_EDITOR_ID,
      at: '2026-11-25T10:00:00Z',
    })
  })

  it('returns null when no valid actor exists', () => {
    expect(
      resolveProblemLastModified({
        ownerId: NIL_UUID,
        createdAt: '0001-01-01T00:00:00Z',
        updatedAt: '0001-01-01T00:00:00Z',
        metaUpdatedBy: 'null',
        currentRevision: undefined as never,
      }),
    ).toBeNull()
  })
})
