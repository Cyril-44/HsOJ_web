import { afterEach, describe, expect, it, vi } from 'vitest'
import { uploadQueue } from './upload-jobs'
import { ApiResponseError } from '../../shared/api/response'

const deferred = () => {
  let resolve!: () => void
  const promise = new Promise<void>((yes) => (resolve = yes))
  return { promise, resolve }
}
afterEach(() => uploadQueue.setAccount(''))

describe('background upload concurrency', () => {
  it('runs at most three jobs concurrently and starts the next when one finishes', async () => {
    uploadQueue.setAccount('three-at-once')
    let started = 0
    const gates = Array.from({ length: 4 }, deferred)
    for (let index = 0; index < gates.length; index++)
      expect(
        uploadQueue.enqueue({
          id: `parallel-${index}`,
          label: 'file',
          account: 'three-at-once',
          run: async () => {
            started++
            await gates[index]!.promise
          },
        }),
      ).toBe(true)
    await Promise.resolve()
    await Promise.resolve()
    expect(started).toBe(3)
    gates[0]!.resolve()
    await vi.waitFor(() => expect(started).toBe(4))
    gates.slice(1).forEach((gate) => gate.resolve())
    await vi.waitFor(() =>
      expect(
        uploadQueue.items.value.every((item) => item.status === 'completed'),
      ).toBe(true),
    )
  })

  it('aborts every active job when the account changes', async () => {
    uploadQueue.setAccount('before-logout')
    const signals: AbortSignal[] = []
    for (let index = 0; index < 4; index++)
      uploadQueue.enqueue({
        id: `logout-${index}`,
        label: 'file',
        account: 'before-logout',
        run: (_progress, signal) => {
          signals.push(signal)
          return new Promise<void>(() => undefined)
        },
      })
    await Promise.resolve()
    await Promise.resolve()
    expect(signals).toHaveLength(3)
    uploadQueue.setAccount('after-logout')
    expect(signals.every((signal) => signal.aborted)).toBe(true)
    expect(uploadQueue.items.value).toHaveLength(0)
  })

  it('records synchronous failures and rejects duplicate tracking ids', async () => {
    uploadQueue.setAccount('failure-case')
    expect(
      uploadQueue.enqueue({
        id: 'same-id',
        label: 'first',
        account: 'failure-case',
        problemSlug: 'same-problem',
        run: () => {
          throw new Error('sync failure')
        },
      }),
    ).toBe(true)
    expect(
      uploadQueue.enqueue({
        id: 'same-id',
        label: 'duplicate',
        account: 'failure-case',
        run: async () => undefined,
      }),
    ).toBe(false)
    expect(uploadQueue.hasPendingForProblem('same-problem')).toBe(true)
    await vi.waitFor(() =>
      expect(uploadQueue.items.value[0]?.status).toBe('error'),
    )
  })

  it('releases a slot while awaiting conflict and continues through new conflicts', async () => {
    uploadQueue.setAccount('conflict-flow')
    const conflict = (index: number) =>
      new ApiResponseError(409, 'drive_upload_conflict', 'conflict', {
        operationId: 'op',
        choiceIndex: index,
        conflict: {
          index,
          existing: {
            id: `e${index}`,
            path: `/p${index}`,
            name: 'old',
            kind: 'file',
            size: 1,
          },
          incoming: { path: `/p${index}`, name: 'new', kind: 'file', size: 1 },
          canReplace: true,
        },
      })
    let resolved = 0
    expect(
      uploadQueue.enqueue({
        id: 'conflicted',
        label: 'conflict',
        account: 'conflict-flow',
        run: async () => {
          throw conflict(0)
        },
        resolveConflict: async (choices) => {
          resolved++
          expect(choices).toHaveLength(resolved === 1 ? 1 : 2)
          if (resolved === 1) throw conflict(1)
        },
      }),
    ).toBe(true)
    await vi.waitFor(() =>
      expect(uploadQueue.items.value[0]?.status).toBe('conflict'),
    )
    let ran = false
    uploadQueue.enqueue({
      id: 'other',
      label: 'other',
      account: 'conflict-flow',
      run: async () => {
        ran = true
      },
    })
    await vi.waitFor(() => expect(ran).toBe(true))
    expect(
      uploadQueue.resolve('conflicted', {
        action: 'rename',
        incomingName: 'new name',
      }),
    ).toBe(true)
    await vi.waitFor(() =>
      expect(
        uploadQueue.items.value.find((x) => x.id === 'conflicted')?.conflict
          ?.index,
      ).toBe(1),
    )
    expect(
      uploadQueue.items.value.find((x) => x.id === 'conflicted')?.status,
    ).toBe('conflict')
    expect(uploadQueue.resolve('conflicted', { action: 'discard' })).toBe(true)
    await vi.waitFor(() =>
      expect(
        uploadQueue.items.value.find((x) => x.id === 'conflicted')?.status,
      ).toBe('completed'),
    )
  })

  it('keeps a conflict actionable after resolution errors and clears it on logout', async () => {
    uploadQueue.setAccount('conflict-retry')
    const conflict = new ApiResponseError(
      409,
      'drive_upload_conflict',
      'conflict',
      {
        choiceIndex: 0,
        conflict: {
          index: 0,
          existing: { id: 'e', path: '/x', name: 'x', kind: 'file', size: 1 },
          incoming: { path: '/x', name: 'x', kind: 'file', size: 1 },
          canReplace: true,
        },
      },
    )
    let attempts = 0
    uploadQueue.enqueue({
      id: 'retry',
      label: 'retry',
      account: 'conflict-retry',
      run: async () => {
        throw conflict
      },
      resolveConflict: async () => {
        attempts++
        if (attempts === 1) throw new Error('occupied')
      },
    })
    await vi.waitFor(() =>
      expect(uploadQueue.items.value[0]?.status).toBe('conflict'),
    )
    uploadQueue.resolve('retry', { action: 'rename', incomingName: 'x' })
    await vi.waitFor(() =>
      expect(uploadQueue.items.value[0]?.error).toBe('occupied'),
    )
    expect(uploadQueue.items.value[0]?.status).toBe('conflict')
    expect(
      uploadQueue.resolve('retry', { action: 'rename', incomingName: 'x2' }),
    ).toBe(true)
    await vi.waitFor(() =>
      expect(uploadQueue.items.value[0]?.status).toBe('completed'),
    )
    uploadQueue.setAccount('logged-out')
    expect(uploadQueue.items.value).toHaveLength(0)
    expect(uploadQueue.resolve('retry', { action: 'discard' })).toBe(false)
  })
})
