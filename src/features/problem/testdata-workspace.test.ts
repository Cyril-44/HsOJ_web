import { describe, expect, it, vi } from 'vitest'
vi.mock('../../shared/api/http', () => ({ http: {}, unwrapResponse: vi.fn() }))
vi.mock('../file/api', () => ({
  fileApi: { upload: vi.fn() },
  fileJson: vi.fn(),
}))
import {
  emptyWorkspace,
  previewable,
  workspacePayload,
  workspaceFromSnapshot,
  workspaceSignature,
  type TestdataSnapshot,
} from './testdata-workspace'
import { createDraftCase } from './testdata-draft'
describe('testdata workspace', () => {
  it('uses byte length and excludes exactly 1 KiB', () => {
    expect(previewable('')).toBe(true)
    expect(previewable('a'.repeat(1023))).toBe(true)
    expect(previewable('a'.repeat(1024))).toBe(false)
    expect(previewable('中'.repeat(342))).toBe(false)
  })
  it('applies the selected type to all cases and keeps incomplete draft fields', () => {
    const draft = emptyWorkspace()
    draft.typeCode = 'interactive'
    draft.groups[0].cases.push(
      createDraftCase({
        type: 'traditional',
        weight: 0,
        input: { text: '\n' },
      }),
    )
    const payload = workspacePayload(draft)
    expect(payload.groups[0].cases![0]).toMatchObject({
      type: 'interactive',
      weight: 0,
      input: { text: '\n' },
    })
    expect(payload.groups[0]).not.toHaveProperty('key')
    expect(payload.groups[0].cases![0]).not.toHaveProperty('key')
  })
  it('preserves explicit subtask mode and group order on restore', () => {
    const snapshot = {
      version: 5,
      typeCode: 'communication',
      subtaskMode: true,
      groups: [
        { name: 'B', scoreWeight: 20, scoringType: 'group_min', cases: [] },
        { name: 'A', scoreWeight: 80, scoringType: 'sum', cases: [] },
      ],
    } as unknown as TestdataSnapshot
    const draft = workspaceFromSnapshot(snapshot)
    expect(draft.subtaskMode).toBe(true)
    expect(draft.groups.map((g) => g.name)).toEqual(['B', 'A'])
    const before = workspaceSignature(draft)
    draft.subtaskMode = false
    expect(workspaceSignature(draft)).not.toBe(before)
    expect(snapshot.groups[0]).not.toHaveProperty('key')
  })
})
