import { describe, expect, it } from 'vitest'
import { latestRevision, mergeSubmission, SubmissionEventDecoder } from './live'
import type { SubmissionRevision, SubmissionView } from './types'

function revision(version: string, status = 'running', n = 1) {
  return {
    id: `revision-${n}`,
    revisionNo: n,
    status,
    progress: { version, completed: 1, total: 3, phase: 'judging' },
  } as SubmissionRevision
}

describe('live submission ordering', () => {
  it('does not undo a visibility change when a stale judge snapshot arrives', () => {
    const run = revision('10-2')
    const sharing = { id: 'private', version: 3, isPublic: false, isOpenSource: false, changedBy: 'owner', createdAt: '2026-11-01T00:00:00Z' }
    const before = { id: 'submission', sharing, currentRevision: run, revisions: [run] } as SubmissionView
    const after = { ...before, sharing: { ...sharing, id: 'open', version: 2, isPublic: true, isOpenSource: true } }
    expect(mergeSubmission(before, after).sharing).toBe(sharing)
  })
  it('replaces cached visible results when contest policy becomes compilation-only', () => {
    const visible = {
      ...revision('10-2', 'done'),
      resultVisibility: 'full' as const,
      score: 100,
    }
    const hidden = {
      ...revision('10-1'),
      resultVisibility: 'compile_only' as const,
    }
    expect(latestRevision(visible, hidden)).toBe(hidden)
    const before = {
      id: 'submission',
      resultVisibility: 'full',
      currentRevision: visible,
      revisions: [visible],
    } as SubmissionView
    const after = {
      ...before,
      resultVisibility: 'compile_only',
      currentRevision: hidden,
      revisions: [hidden],
    } as SubmissionView
    expect(mergeSubmission(before, after)).toBe(after)
  })
  it('keeps the newest progress when SSE, polling and reconnect overlap', () => {
    const current = revision('10-10')
    expect(latestRevision(current, revision('10-9'))).toBe(current)
    expect(latestRevision(current, revision('9-100'))).toBe(current)
    expect(latestRevision(current, { ...current, progress: undefined })).toBe(
      current,
    )
    const next = revision('10-11')
    expect(latestRevision(current, next)).toBe(next)
    const terminal = revision('10-10', 'done')
    expect(latestRevision(current, terminal)).toBe(terminal)
    expect(latestRevision(terminal, revision('20-1'))).toBe(terminal)
  })
  it('preserves a rejudge and history when an older snapshot arrives', () => {
    const current = revision('20-0', 'running', 2)
    const previous = revision('19-0', 'done')
    const view = {
      id: 'submission',
      currentRevision: current,
      currentRevisionId: current.id,
      revisions: [previous, current],
    } as SubmissionView
    const merged = mergeSubmission(view, {
      ...view,
      currentRevision: previous,
      revisions: [previous],
    })
    expect(merged.currentRevision).toBe(current)
    expect(merged.currentRevisionId).toBe(current.id)
    expect(merged.revisions).toHaveLength(2)
  })
})

describe('submission event stream framing', () => {
  it('decodes split UTF-8, CRLF, comments and multiple data lines', () => {
    const text =
      ': heartbeat\r\n\r\nevent: submission.snapshot\r\ndata: {"title":"正在评测"}\r\n\r\ndata: first\ndata: second\n\n'
    const decoder = new SubmissionEventDecoder()
    const output: string[] = []
    for (const byte of new TextEncoder().encode(text))
      output.push(...decoder.push(new Uint8Array([byte])))
    expect(output).toEqual(['{"title":"正在评测"}', 'first\nsecond'])
  })
  it('receives complete result snapshots larger than 4 MiB', () => {
    const decoder = new SubmissionEventDecoder()
    expect(decoder.push(new TextEncoder().encode('data: {"id":1}'))).toEqual([])
    expect(decoder.push(new TextEncoder().encode('\n\n'))).toEqual(['{"id":1}'])
    const result = JSON.stringify({ cases: 'x'.repeat(4 * 1024 * 1024 + 1) })
    const data = new TextEncoder().encode(`data: ${result}`)
    expect(decoder.push(data.subarray(0, data.length - 10))).toEqual([])
    expect(decoder.push(data.subarray(data.length - 10))).toEqual([])
    expect(decoder.push(new TextEncoder().encode('\n\n'))).toEqual([result])
    const chunked = new SubmissionEventDecoder()
    for (let offset = 0; offset < data.length; offset += 16384)
      expect(chunked.push(data.subarray(offset, offset + 16384))).toEqual([])
    expect(chunked.push(new TextEncoder().encode('\n\n'))).toEqual([result])
  })
})
