import { describe, expect, it, vi } from 'vitest'
import {
  parseResponseTotalBytes,
  readResponseBlobWithProgress,
  readResponseBytesWithProgress,
} from './download-stream'

function streamResponse(
  chunks: Uint8Array[],
  headers: Record<string, string> = {},
): Response {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk)
      controller.close()
    },
  })
  return new Response(stream, { status: 200, headers })
}

describe('download stream reader', () => {
  it('parses valid Content-Length and ignores compressed encodings', () => {
    expect(
      parseResponseTotalBytes(
        new Response('abc', { headers: { 'Content-Length': '3' } }),
      ),
    ).toBe(3)
    expect(
      parseResponseTotalBytes(
        new Response('abc', {
          headers: { 'Content-Length': '3', 'Content-Encoding': 'gzip' },
        }),
      ),
    ).toBeUndefined()
    expect(
      parseResponseTotalBytes(
        new Response('abc', { headers: { 'Content-Length': 'invalid' } }),
      ),
    ).toBeUndefined()
  })

  it('streams chunks with determinate total bytes and assembles exact payload', async () => {
    const encoder = new TextEncoder()
    const c1 = encoder.encode('hello ')
    const c2 = encoder.encode('world!')
    const total = c1.byteLength + c2.byteLength
    const progress: Array<[number, number | undefined]> = []
    const onActivity = vi.fn()

    const blob = await readResponseBlobWithProgress(
      streamResponse([c1, c2], {
        'Content-Type': 'text/plain',
        'Content-Length': String(total),
      }),
      (loaded, reportedTotal) => progress.push([loaded, reportedTotal]),
      { throttleMs: 0, onActivity },
    )

    expect(await blob.text()).toBe('hello world!')
    expect(blob.type).toBe('text/plain')
    expect(onActivity).toHaveBeenCalledTimes(2)
    expect(progress[0]).toEqual([0, total])
    expect(progress).toContainEqual([c1.byteLength, total])
    expect(progress.at(-1)).toEqual([total, total])
  })

  it('handles unknown length streams and reports final received bytes', async () => {
    const c1 = new Uint8Array([1, 2, 3, 4])
    const c2 = new Uint8Array([5, 6])
    const progress: Array<[number, number | undefined]> = []

    const bytes = await readResponseBytesWithProgress(
      streamResponse([c1, c2]),
      (loaded, total) => progress.push([loaded, total]),
      { throttleMs: 0 },
    )

    expect(Array.from(bytes)).toEqual([1, 2, 3, 4, 5, 6])
    expect(progress[0]).toEqual([0, undefined])
    expect(progress[1]).toEqual([4, undefined])
    expect(progress.at(-1)).toEqual([6, 6])
  })

  it('aborts promptly when AbortSignal fires mid-stream', async () => {
    const controller = new AbortController()
    let release!: () => void
    const stream = new ReadableStream<Uint8Array>({
      async start(streamController) {
        streamController.enqueue(new Uint8Array([1, 2]))
        await new Promise<void>((resolve) => {
          release = resolve
        })
        streamController.enqueue(new Uint8Array([3, 4]))
        streamController.close()
      },
    })
    const promise = readResponseBytesWithProgress(
      new Response(stream, { headers: { 'Content-Length': '4' } }),
      () => undefined,
      { signal: controller.signal, throttleMs: 0 },
    )
    controller.abort()
    release?.()
    await expect(promise).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('propagates session check errors during streaming', async () => {
    let calls = 0
    const checkSession = () => {
      calls += 1
      if (calls >= 3) throw new Error('session_changed')
    }
    const response = streamResponse([
      new Uint8Array([1]),
      new Uint8Array([2]),
      new Uint8Array([3]),
    ])
    await expect(
      readResponseBytesWithProgress(response, () => undefined, {
        checkSession,
        throttleMs: 0,
      }),
    ).rejects.toThrow('session_changed')
  })

  it('falls back cleanly when response.body is unavailable', async () => {
    const progress: Array<[number, number | undefined]> = []
    const fakeResponse = {
      status: 200,
      headers: new Headers({ 'Content-Length': '4' }),
      body: null,
      arrayBuffer: async () => new Uint8Array([9, 8, 7, 6]).buffer,
    } as unknown as Response

    const bytes = await readResponseBytesWithProgress(
      fakeResponse,
      (loaded, total) => progress.push([loaded, total]),
    )
    expect(Array.from(bytes)).toEqual([9, 8, 7, 6])
    expect(progress.at(-1)).toEqual([4, 4])
  })
})
