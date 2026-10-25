import { http, unwrapResponse } from '../../shared/api/http'
import { fileJson } from '../file/api'
import {
  createDraftGroup,
  draftFromRevision,
  serializeDraft,
  type DraftGroup,
} from './testdata-draft'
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
const path = (slug: string) => `/problems/${encodeURIComponent(slug)}/testdata`
export const testdataWorkspaceApi = {
  read: (slug: string) =>
    unwrapResponse<TestdataSnapshot>(http.get(`${path(slug)}/draft`)),
  history: (slug: string) =>
    unwrapResponse<{ items: TestdataHistoryEntry[] }>(
      http.get(`${path(slug)}/draft/history`),
    ),
  save: (slug: string, payload: TestdataWrite) =>
    unwrapResponse<TestdataSnapshot>(http.put(`${path(slug)}/draft`, payload)),
  publish: (slug: string, payload: TestdataWrite) =>
    unwrapResponse<{ draft: TestdataSnapshot; publishedRevisionId: string }>(
      http.post(`${path(slug)}/publish`, payload),
    ),
  restore: (
    slug: string,
    version: number,
    expectedVersion: number,
    reason: string,
  ) =>
    unwrapResponse<TestdataSnapshot>(
      http.post(`${path(slug)}/draft/restore`, {
        version,
        expectedVersion,
        reason,
      }),
    ),
  preview: (slug: string, id: string) =>
    fileJson<TestdataPreview>(
      `${path(slug)}/files/${encodeURIComponent(id)}/preview`,
      { action: 'file_read' },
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
