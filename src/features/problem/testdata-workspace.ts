import { http, unwrapResponse } from '../../shared/api/http'
import { fileJson } from '../file/api'
import {
  createDraftCase,
  createDraftGroup,
  draftFromRevision,
  serializeDraft,
  type DraftGroup,
} from './testdata-draft'
import type { ImportPlan } from './problem-package'
import type { TestCaseGroup, TestCaseGroupInput, TestCaseType } from './types'
export const PREVIEW_LIMIT = 1024
export type TestdataDocument = {
  typeCode: TestCaseType
  subtaskMode: boolean
  groups: DraftGroup[]
}
export type TestdataSnapshot = {
  version: number
  typeCode: TestCaseType
  subtaskMode: boolean
  groups: TestCaseGroup[]
  reason: string
  updatedAt: string
  updatedBy: string
}
export type TestdataGroupSummary = {
  name: string
  scoringType: string
  score: number
  caseCount: number
  dependencyGroupNames?: string[]
}
export type TestdataHistoryEntry = Omit<TestdataSnapshot, 'groups'> & {
  groups: TestdataGroupSummary[]
}
export type TestdataWrite = {
  expectedVersion: number
  typeCode: TestCaseType
  subtaskMode: boolean
  groups: TestCaseGroupInput[]
  reason: string
}
export type TestdataPreview = {
  fileId: string
  size: number
  editable: boolean
  text?: string
  contentType: string
}
const path = (slug: string) => `/problems/${encodeURIComponent(slug)}/editor`
export const testdataWorkspaceApi = {
  read: (slug: string) =>
    unwrapResponse<TestdataSnapshot>(http.get(`${path(slug)}/testdata`)),
  preview: (slug: string, id: string) =>
    fileJson<TestdataPreview>(
      `/problems/${encodeURIComponent(slug)}/testdata/files/${encodeURIComponent(id)}/preview`,
    ),
}
export function workspaceFromSnapshot(
  snapshot: TestdataSnapshot,
): TestdataDocument {
  return {
    typeCode: snapshot.typeCode,
    subtaskMode: snapshot.subtaskMode,
    groups: draftFromRevision({ groups: snapshot.groups } as Parameters<
      typeof draftFromRevision
    >[0]),
  }
}
export function emptyWorkspace(): TestdataDocument {
  return {
    typeCode: 'traditional',
    subtaskMode: false,
    groups: [createDraftGroup({ name: 'default' })],
  }
}
export function switchSubtaskMode(
  document: TestdataDocument,
  enabled: boolean,
) {
  document.subtaskMode = enabled
  const group = document.groups[0]
  if (document.groups.length === 1 && group.cases.length === 0) {
    const defaultName = enabled
      ? group.name.toLowerCase() === 'default'
      : group.name === 'Subtask 1'
    if (defaultName) {
      group.name = enabled ? 'Subtask 1' : 'Default'
      group.scoringType = enabled ? 'group_min' : 'sum'
    }
  }
  if (!enabled && document.groups.length > 1)
    document.groups = [
      createDraftGroup({
        name: 'Default',
        cases: document.groups.flatMap((group) => group.cases),
      }),
    ]
}
export function workspacePayload(document: TestdataDocument) {
  const groups = serializeDraft(document.groups)
  for (const [index, group] of groups.entries()) {
    group.score = document.groups[index].score
    group.timeLimitMs = document.groups[index].timeLimitMs
    group.memoryLimitKb = document.groups[index].memoryLimitKb
    for (const item of group.cases ?? []) item.type = document.typeCode
  }
  return {
    typeCode: document.typeCode,
    subtaskMode: document.subtaskMode,
    groups,
  }
}
export function workspaceSignature(document: TestdataDocument) {
  return JSON.stringify(workspacePayload(document))
}
export function previewable(text: string) {
  return new TextEncoder().encode(text).byteLength < PREVIEW_LIMIT
}

function uniqueGroupName(base: string, used: Set<string>): string {
  if (!used.has(base)) {
    used.add(base)
    return base
  }
  let suffix = 2
  while (used.has(`${base} (${suffix})`)) suffix++
  const candidate = `${base} (${suffix})`
  used.add(candidate)
  return candidate
}

/** 将包导入方案合入当前测试数据文档，保留子任务计分、分值、时空与依赖。 */
export function applyImportPlan(
  document: TestdataDocument,
  plan: ImportPlan,
): TestdataDocument {
  const hasExplicitStructure =
    plan.groups.length > 1 ||
    plan.timeLimitMs !== undefined ||
    plan.memoryLimitKb !== undefined ||
    plan.groups.some(
      (group) =>
        group.score !== null ||
        group.scoringType !== undefined ||
        group.timeLimitMs !== undefined ||
        group.memoryLimitKb !== undefined ||
        (group.dependencyGroupNames?.length ?? 0) > 0,
    )

  const planGroups = plan.groups.map((group, index) =>
    createDraftGroup({
      name: group.name || `Subtask ${index + 1}`,
      scoringType:
        group.scoringType ?? (plan.groups.length > 1 ? 'group_min' : 'sum'),
      score: group.score === null ? undefined : group.score,
      timeLimitMs: group.timeLimitMs ?? plan.timeLimitMs,
      memoryLimitKb: group.memoryLimitKb ?? plan.memoryLimitKb,
      dependencyGroupNames: [...(group.dependencyGroupNames ?? [])],
      cases: group.cases.map((item) =>
        createDraftCase({
          type: document.typeCode,
          input: { fileId: item.inputId },
          ...(item.answerId
            ? { expectedOutput: { fileId: item.answerId } }
            : {}),
        }),
      ),
    }),
  )

  if (planGroups.length === 0) return document

  if (!hasExplicitStructure && planGroups.length === 1) {
    if (document.groups.length === 0) {
      return { ...document, groups: [planGroups[0]] }
    }
    const nextGroups = document.groups.map((g, idx) =>
      idx === 0 ? { ...g, cases: [...g.cases, ...planGroups[0].cases] } : g,
    )
    return { ...document, groups: nextGroups }
  }

  const isBlankPlaceholder =
    document.groups.length === 1 && document.groups[0].cases.length === 0
  const baseGroups = isBlankPlaceholder ? [] : document.groups
  const usedNames = new Set(baseGroups.map((g) => g.name.trim()).filter(Boolean))
  const renameMap = new Map<string, string>()
  const renamedGroups = planGroups.map((group) => {
    const oldName = group.name.trim()
    const nextName = uniqueGroupName(oldName, usedNames)
    renameMap.set(oldName, nextName)
    return { ...group, name: nextName }
  })
  for (const group of renamedGroups) {
    group.dependencyGroupNames = group.dependencyGroupNames.map(
      (dep) => renameMap.get(dep) ?? dep,
    )
  }

  const nextGroups = [...baseGroups, ...renamedGroups]
  const enableSubtasks =
    document.subtaskMode ||
    nextGroups.length > 1 ||
    renamedGroups.some((g) => g.scoringType === 'group_min')
  return {
    ...document,
    subtaskMode: enableSubtasks,
    groups: nextGroups,
  }
}
