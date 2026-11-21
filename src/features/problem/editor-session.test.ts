import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ProblemEditorSession } from './editor-session'
const requests = vi.hoisted(() => ({
  patch: vi.fn(),
  post: vi.fn(),
  get: vi.fn(),
}))
vi.mock('../../shared/api/http', () => ({
  http: requests,
  unwrapResponse: (value: unknown) => value,
}))
const ack = (version: number) => ({
  version,
  sectionVersions: {
    statement: version,
    config: version,
    testdata: version,
    acl: version,
  },
  revisionId: `r${version}`,
  publishedRevisionId: 'published',
  updatedAt: '',
})
function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: Error) => void
  const promise = new Promise<T>((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}
beforeEach(() => {
  vi.useFakeTimers()
  vi.clearAllMocks()
})
afterEach(() => {
  vi.useRealTimers()
})
describe('one whole-problem save queue', () => {
  it('debounces module changes and only acknowledges captured input', async () => {
    const session = new ProblemEditorSession()
    session.reset('task', 1)
    let text = 'one',
      saved = ''
    const pending = deferred<ReturnType<typeof ack>>()
    requests.patch
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce(ack(3))
    session.register(() => {
      const captured = text
      return text === saved
        ? null
        : {
            changes: { branches: [{ branch: 'Default', title: captured }] },
            accept: () => {
              saved = captured
            },
          }
    })
    session.schedule()
    await vi.advanceTimersByTimeAsync(1500)
    text = 'two'
    session.schedule()
    await vi.advanceTimersByTimeAsync(1999)
    expect(requests.patch).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(requests.patch).toHaveBeenCalledTimes(1)
    text = 'three'
    pending.resolve(ack(2))
    await Promise.resolve()
    await Promise.resolve()
    await session.flush('save')
    expect(text).toBe('three')
    expect(saved).toBe('three')
    expect(requests.patch.mock.calls[1]![1]).toMatchObject({
      expectedRevisions: { statement: 2 },
      branches: [{ title: 'three' }],
    })
    session.dispose()
  })
  it('serializes publish and file writes after all queued modules', async () => {
    const session = new ProblemEditorSession()
    session.reset('task', 4)
    let dirty = true
    session.register(() =>
      dirty
        ? {
            changes: { metadata: { tags: ['graph'], reason: '' } },
            accept: () => {
              dirty = false
            },
          }
        : null,
    )
    requests.patch.mockResolvedValue(ack(5))
    requests.post.mockResolvedValue(ack(6))
    await session.publish('publish')
    expect(requests.post.mock.calls[0]![1]).toMatchObject({
      expectedRevisions: { statement: 5, config: 5, testdata: 5 },
    })
    await session.fileWrite(async (headers, acknowledge) => {
      expect(headers['If-Match']).toBe('"6"')
      acknowledge(7)
    })
    expect(session.version.value).toBe(6)
    expect(session.sectionVersions.value.testdata).toBe(7)
    session.dispose()
  })
  it('preserves failed captures and retries with the same expected revision', async () => {
    const session = new ProblemEditorSession()
    session.reset('task', 3)
    let accepted = 0
    session.register(() => ({
      changes: { timeLimitMs: 2000 },
      accept: () => {
        accepted++
      },
    }))
    requests.patch
      .mockRejectedValueOnce(new Error('409'))
      .mockResolvedValueOnce(ack(4))
    await expect(session.flush('save')).rejects.toThrow('409')
    expect(session.failed.value).toBe(true)
    expect(session.version.value).toBe(3)
    expect(accepted).toBe(0)
    await session.flush('retry')
    expect(accepted).toBe(1)
    expect(session.failed.value).toBe(false)
    expect(requests.patch.mock.calls[1]![1]).toMatchObject({
      expectedRevisions: { config: 3 },
    })
    session.dispose()
  })
  it('isolates an in-flight acknowledgement when navigating to another problem', async () => {
    const session = new ProblemEditorSession()
    session.reset('old', 1)
    const pending = deferred<ReturnType<typeof ack>>()
    requests.patch.mockReturnValue(pending.promise)
    const accept = vi.fn()
    session.register(() => ({ changes: { timeLimitMs: 1000 }, accept }))
    const job = session.flush('old')
    await Promise.resolve()
    await Promise.resolve()
    session.reset('new', 20)
    pending.resolve(ack(2))
    await job
    expect(session.version.value).toBe(20)
    expect(accept).not.toHaveBeenCalled()
    session.dispose()
  })
  it('pins parallel file writes to their slug after navigation without acknowledging a detached editor', async () => {
    const session = new ProblemEditorSession()
    session.reset('old-problem', 4)
    session.reset('new-problem', 12)
    requests.get.mockResolvedValueOnce({
      currentRevision: { revisionNo: 21 },
    })
    let headers: Record<string, string> | undefined
    await session.parallelFileWriteFor(
      'old-problem',
      async (value, acknowledge) => {
        headers = value
        acknowledge(22)
        return 'saved'
      },
    )
    expect(requests.get).toHaveBeenCalledWith('/problems/old-problem/editor')
    expect(headers?.['If-Match']).toBe('"21"')
    expect(session.version.value).toBe(12)
    session.dispose()
  })
  it('restores each selected section using its own current section version', async () => {
    const session = new ProblemEditorSession()
    session.reset('task', 20, {
      statement: 4,
      config: 8,
      testdata: 12,
      acl: 16,
    })
    requests.post.mockResolvedValue(ack(21))
    for (const [section, version] of [
      ['statement', 4],
      ['config', 8],
      ['testdata', 12],
      ['acl', 16],
    ] as const) {
      await session.restoreSection(
        section,
        `revision-${section}`,
        version,
        'restore',
      )
    }
    expect(requests.post.mock.calls.map(([url, body]) => [url, body])).toEqual([
      [
        '/problems/task/history/statement/revision-statement/restore',
        { expectedRevision: 4, reason: 'restore' },
      ],
      [
        '/problems/task/history/config/revision-config/restore',
        { expectedRevision: 8, reason: 'restore' },
      ],
      [
        '/problems/task/history/testdata/revision-testdata/restore',
        { expectedRevision: 12, reason: 'restore' },
      ],
      [
        '/problems/task/history/acl/revision-acl/restore',
        { expectedRevision: 16, reason: 'restore' },
      ],
    ])
    session.dispose()
  })
  it('continues an accepted file write after the editor detaches', async () => {
    const session = new ProblemEditorSession()
    session.reset('task', 4)
    session.dispose()
    requests.get.mockResolvedValueOnce({
      currentRevision: { revisionNo: 9 },
    })
    let headers: Record<string, string> | undefined
    await session.parallelFileWriteFor('task', async (value) => {
      headers = value
      return 'saved'
    })
    expect(headers?.['If-Match']).toBe('"9"')
    expect(session.version.value).toBe(4)
  })
  it('starts same-problem file transfers in parallel and accepts contiguous acknowledgements out of order', async () => {
    const session = new ProblemEditorSession()
    session.reset('task', 10)
    const uploads: Array<(value: number) => void> = []
    const first = session.parallelFileWriteFor(
      'task',
      (headers, acknowledge) => {
        expect(headers['If-Match']).toBe('"10"')
        return new Promise<number>((resolve) => {
          uploads.push((version) => {
            acknowledge(version, version - 1)
            resolve(version)
          })
        })
      },
    )
    const second = session.parallelFileWriteFor(
      'task',
      (headers, acknowledge) => {
        expect(headers['If-Match']).toBe('"10"')
        return new Promise<number>((resolve) => {
          uploads.push((version) => {
            acknowledge(version, version - 1)
            resolve(version)
          })
        })
      },
    )
    for (let turn = 0; turn < 12; turn++) await Promise.resolve()
    expect(uploads).toHaveLength(2)
    uploads[1]!(12)
    await second
    expect(session.version.value).toBe(10)
    uploads[0]!(11)
    await first
    expect(session.version.value).toBe(10)
    expect(session.sectionVersions.value.testdata).toBe(12)
    session.dispose()
  })
  it('does not advance across a foreign revision gap', async () => {
    const session = new ProblemEditorSession()
    session.reset('foreign-gap', 10)
    await session.parallelFileWriteFor(
      'foreign-gap',
      async (_headers, acknowledge) => {
        acknowledge(12, 11)
      },
    )
    expect(session.version.value).toBe(10)
    session.dispose()
  })
  it('applies an upload receipt to a reopened editor only when contiguous', async () => {
    const session = new ProblemEditorSession()
    session.reset('task', 10)
    let acknowledge!: (version: number, previous: number) => void
    let finishUpload!: () => void
    const upload = session.parallelFileWriteFor('task', (_headers, ack) => {
      acknowledge = ack
      return new Promise<void>((resolve) => {
        finishUpload = resolve
      })
    })
    for (let turn = 0; turn < 12; turn++) await Promise.resolve()
    session.reset('elsewhere', 4)
    session.reset('task', 10)
    acknowledge(11, 10)
    expect(session.version.value).toBe(10)
    expect(session.sectionVersions.value.testdata).toBe(11)
    finishUpload()
    await upload
    session.dispose()
  })
  it('waits for another coordinator’s upload and uses its receipt for a strict file write', async () => {
    const oldSession = new ProblemEditorSession()
    oldSession.reset('task', 10)
    let acknowledge!: (version: number, previous: number) => void
    let finishUpload!: () => void
    const upload = oldSession.parallelFileWriteFor('task', (_headers, ack) => {
      acknowledge = ack
      return new Promise<void>((resolve) => {
        finishUpload = resolve
      })
    })
    for (let turn = 0; turn < 12; turn++) await Promise.resolve()

    const reopened = new ProblemEditorSession()
    reopened.reset('task', 10)
    let writeStarted = false
    const write = reopened.fileWrite(async (headers) => {
      writeStarted = true
      expect(headers['If-Match']).toBe('"11"')
    })
    for (let turn = 0; turn < 4; turn++) await Promise.resolve()
    expect(writeStarted).toBe(false)
    oldSession.dispose()
    acknowledge(11, 10)
    finishUpload()
    await Promise.all([upload, write])
    expect(writeStarted).toBe(true)
    reopened.dispose()
  })
  it('continues a file transfer after a preflight revision conflict without accepting local edits', async () => {
    const session = new ProblemEditorSession()
    session.reset('task', 10)
    const accept = vi.fn()
    session.register(() => ({ changes: { timeLimitMs: 2000 }, accept }))
    requests.patch.mockRejectedValueOnce({
      response: { data: { error: { code: 'revision_conflict' } } },
    })
    let headers: Record<string, string> | undefined
    await session.parallelFileWriteFor('task', async (value) => {
      headers = value
    })
    expect(headers?.['If-Match']).toBe('"10"')
    expect(accept).not.toHaveBeenCalled()
    expect(session.version.value).toBe(10)
    expect(session.failed.value).toBe(true)
    session.dispose()
  })
})
