import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  downloadQueue,
  formatDownloadBytes,
  isDownloadCancelled,
} from './download-jobs'

describe('downloadQueue', () => {
  beforeEach(() => {
    downloadQueue.setAccount('user-1:1')
  })

  afterEach(() => {
    downloadQueue.setAccount('reset:0')
  })

  it('tracks determinate progress from waiting to downloading to completed', async () => {
    let finish!: (value: string) => void
    let report!: (loaded: number, total?: number) => void
    const runPromise = downloadQueue.run(
      { filename: 'sample.zip' },
      ({ reportProgress }) => {
        report = reportProgress
        return new Promise<string>((resolve) => {
          finish = resolve
        })
      },
    )

    expect(downloadQueue.items.value).toHaveLength(1)
    expect(downloadQueue.items.value[0]).toMatchObject({
      filename: 'sample.zip',
      status: 'waiting',
      loadedBytes: 0,
    })

    report(512, 1024)
    expect(downloadQueue.items.value[0]).toMatchObject({
      status: 'downloading',
      loadedBytes: 512,
      totalBytes: 1024,
      percent: 50,
    })

    finish('done')
    await expect(runPromise).resolves.toBe('done')
    expect(downloadQueue.items.value[0]).toMatchObject({
      status: 'completed',
      loadedBytes: 1024,
      totalBytes: 1024,
      percent: 100,
    })
  })

  it('cancels an active download and marks it cancelled', async () => {
    let aborted = false
    const runPromise = downloadQueue.run(
      { filename: 'large.bin' },
      ({ signal }) =>
        new Promise<void>((_resolve, reject) => {
          signal.addEventListener('abort', () => {
            aborted = true
            reject(signal.reason)
          })
        }),
    )

    const id = downloadQueue.items.value[0]!.id
    expect(downloadQueue.cancel(id)).toBe(true)
    expect(aborted).toBe(true)
    await expect(runPromise).rejects.toSatisfy(isDownloadCancelled)
    expect(downloadQueue.items.value[0]?.status).toBe('cancelled')
  })

  it('records errors and supports dismiss and clearFinished', async () => {
    await expect(
      downloadQueue.run({ filename: 'broken.txt' }, async () => {
        throw new Error('network failed')
      }),
    ).rejects.toThrow('network failed')

    expect(downloadQueue.items.value[0]).toMatchObject({
      filename: 'broken.txt',
      status: 'error',
      error: 'network failed',
    })

    await downloadQueue.run({ filename: 'ok.txt' }, async ({ reportProgress }) => {
      reportProgress(10, 10)
      return 'ok'
    })
    expect(downloadQueue.items.value).toHaveLength(2)
    expect(downloadQueue.finishedCount.value).toBe(2)

    downloadQueue.clearFinished()
    expect(downloadQueue.items.value).toHaveLength(0)
  })

  it('aborts and clears downloads when switching account', async () => {
    let aborted = false
    const promise = downloadQueue.run({ filename: 'secret.txt' }, ({ signal }) =>
      new Promise<void>((_resolve, reject) => {
        signal.addEventListener('abort', () => {
          aborted = true
          reject(signal.reason)
        })
      }),
    )

    downloadQueue.setAccount('user-2:2')
    expect(aborted).toBe(true)
    expect(downloadQueue.items.value).toHaveLength(0)
    await expect(promise).rejects.toSatisfy(isDownloadCancelled)
  })

  it('formats byte units cleanly', () => {
    expect(formatDownloadBytes(0)).toBe('0 B')
    expect(formatDownloadBytes(512)).toBe('512 B')
    expect(formatDownloadBytes(1536)).toBe('1.5 KiB')
    expect(formatDownloadBytes(2 * 1024 * 1024)).toBe('2.0 MiB')
  })
})
