import { describe, expect, it, vi } from 'vitest'
vi.mock('../../shared/api/http', () => ({ http: {}, unwrapResponse: vi.fn() }))
vi.mock('../file/api', () => ({
  fileApi: { upload: vi.fn() },
  fileJson: vi.fn(),
}))
import {
  applyImportPlan,
  emptyWorkspace,
  previewable,
  workspacePayload,
  workspaceFromSnapshot,
  workspaceSignature,
  switchSubtaskMode,
  type TestdataSnapshot,
} from './testdata-workspace'
import { createDraftCase, createDraftGroup } from './testdata-draft'
describe('testdata workspace', () => {
  it('converts only the empty default placeholder in both directions', () => {
    for (const name of ['default', 'Default']) {
      const draft = emptyWorkspace()
      const group = draft.groups[0]
      group.name = name
      switchSubtaskMode(draft, true)
      expect(draft.subtaskMode).toBe(true)
      expect(group.name).toBe('Subtask 1')
      expect(group.scoringType).toBe('group_min')
      switchSubtaskMode(draft, false)
      expect(draft.subtaskMode).toBe(false)
      expect(group.name).toBe('Default')
      expect(group.scoringType).toBe('sum')
      expect(draft.groups[0]).toBe(group)
    }
  })
  it('keeps named groups, populated groups and their settings when switching', () => {
    const draft = emptyWorkspace()
    draft.groups[0].name = 'Custom'
    draft.groups[0].score = 17
    draft.groups[0].timeLimitMs = 2345
    switchSubtaskMode(draft, true)
    expect(draft.groups[0]).toMatchObject({
      name: 'Custom',
      scoringType: 'sum',
      score: 17,
      timeLimitMs: 2345,
    })
    switchSubtaskMode(draft, false)
    expect(draft.groups[0].name).toBe('Custom')
    draft.groups[0].name = 'Default'
    draft.groups[0].cases.push(createDraftCase({ input: { text: 'data' } }))
    switchSubtaskMode(draft, true)
    expect(draft.groups[0].name).toBe('Default')
    expect(draft.groups[0].scoringType).toBe('sum')
    draft.groups[0].name = 'Subtask 1'
    draft.groups[0].scoringType = 'group_min'
    switchSubtaskMode(draft, false)
    expect(draft.groups[0]).toMatchObject({
      name: 'Subtask 1',
      scoringType: 'group_min',
      score: 17,
    })
  })
  it('merges multiple subtasks into a default Sum group without losing cases', () => {
    const draft = emptyWorkspace()
    const cases = [
      createDraftCase({ input: { fileId: 'input-1' } }),
      createDraftCase({ expectedOutput: { text: 'answer' } }),
    ]
    draft.groups = cases.map((item, index) =>
      createDraftGroup({
        name: `Subtask ${index + 1}`,
        scoringType: 'group_min',
        cases: [item],
      }),
    )
    switchSubtaskMode(draft, false)
    expect(draft.groups).toHaveLength(1)
    expect(draft.groups[0]).toMatchObject({
      name: 'Default',
      scoringType: 'sum',
      cases,
    })
  })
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
        input: { text: '\n' },
      }),
    )
    const payload = workspacePayload(draft)
    expect(payload.groups[0].cases![0]).toMatchObject({
      type: 'interactive',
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

  it('replaces blank placeholder and preserves 40/60 subtask scores, limits and dependencies on import', () => {
    const blank = emptyWorkspace()
    const imported = applyImportPlan(blank, {
      format: 'luogu',
      warnings: [],
      groups: [
        {
          name: 'Subtask 1',
          score: 40,
          scoringType: 'group_min',
          timeLimitMs: 1000,
          memoryLimitKb: 256000,
          cases: [{ inputId: 'f1', answerId: 'a1' }],
        },
        {
          name: 'Subtask 2',
          score: 60,
          scoringType: 'group_min',
          timeLimitMs: 2000,
          memoryLimitKb: 512000,
          dependencyGroupNames: ['Subtask 1'],
          cases: [{ inputId: 'f2', answerId: 'a2' }],
        },
      ],
    })
    expect(imported.subtaskMode).toBe(true)
    expect(imported.groups).toHaveLength(2)
    expect(imported.groups[0]).toMatchObject({
      name: 'Subtask 1',
      score: 40,
      scoringType: 'group_min',
      timeLimitMs: 1000,
      memoryLimitKb: 256000,
    })
    expect(imported.groups[1]).toMatchObject({
      name: 'Subtask 2',
      score: 60,
      scoringType: 'group_min',
      timeLimitMs: 2000,
      memoryLimitKb: 512000,
      dependencyGroupNames: ['Subtask 1'],
    })

    // Merging again preserves existing non-empty groups and deduplicates names & deps.
    const merged = applyImportPlan(imported, {
      format: 'luogu',
      warnings: [],
      groups: [
        {
          name: 'Subtask 1',
          score: 40,
          scoringType: 'group_min',
          cases: [{ inputId: 'f3', answerId: 'a3' }],
        },
        {
          name: 'Subtask 2',
          score: 60,
          scoringType: 'group_min',
          dependencyGroupNames: ['Subtask 1'],
          cases: [{ inputId: 'f4', answerId: 'a4' }],
        },
      ],
    })
    expect(merged.groups.map((g) => g.name)).toEqual([
      'Subtask 1',
      'Subtask 2',
      'Subtask 1 (2)',
      'Subtask 2 (2)',
    ])
    expect(merged.groups[3]!.dependencyGroupNames).toEqual(['Subtask 1 (2)'])
  })

  it('writes package top-level time/memory defaults into imported groups without per-group overrides', () => {
    const blank = emptyWorkspace()
    const imported = applyImportPlan(blank, {
      format: 'hydro',
      timeLimitMs: 1500,
      memoryLimitKb: 524288,
      warnings: [],
      groups: [
        {
          name: 'Subtask 1',
          score: 40,
          scoringType: 'group_min',
          cases: [{ inputId: 'f1', answerId: 'a1' }],
        },
        {
          name: 'Subtask 2',
          score: 60,
          scoringType: 'group_min',
          timeLimitMs: 3000,
          cases: [{ inputId: 'f2', answerId: 'a2' }],
        },
      ],
    })
    expect(imported.groups[0]).toMatchObject({
      name: 'Subtask 1',
      timeLimitMs: 1500,
      memoryLimitKb: 524288,
    })
    expect(imported.groups[1]).toMatchObject({
      name: 'Subtask 2',
      timeLimitMs: 3000,
      memoryLimitKb: 524288,
    })
  })
})
