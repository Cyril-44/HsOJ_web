import { afterEach, describe, expect, it, vi } from 'vitest'
import { uploadQueue } from './upload-jobs'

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
})
