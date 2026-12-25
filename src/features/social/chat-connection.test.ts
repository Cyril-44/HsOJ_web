import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({ token: vi.fn(), refresh: vi.fn() }))
const captcha = vi.hoisted(() => ({ resolveHeaders: vi.fn() }))
vi.mock('../../shared/api/http', () => ({
  apiBaseUrl: '/api',
  http: {},
  unwrapResponse: vi.fn(),
  createIdempotencyKey: vi.fn(),
  getValidAccessToken: auth.token,
  refreshAccessToken: auth.refresh,
}))
vi.mock('../../shared/api/recaptcha', () => ({
  resolveRecaptchaHeaders: captcha.resolveHeaders,
}))
import { listenChat } from './api'

function openStream() {
  let close!: () => void
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      close = () => controller.close()
    },
  })
  return {
    response: new Response(body, {
      headers: { 'Content-Type': 'text/event-stream' },
    }),
    close: () => close(),
  }
}

beforeEach(() => {
  vi.useFakeTimers()
  auth.token.mockReset().mockResolvedValue('access')
  auth.refresh.mockReset().mockResolvedValue('fresh')
  captcha.resolveHeaders
    .mockReset()
    .mockResolvedValue({ action: null, headers: {} })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('chat connection status', () => {
  it('updates peer presence without reloading messages or notifying the user', async () => {
    const controller = new AbortController()
    const changed = vi.fn(),
      notice = vi.fn(),
      update = vi.fn()
    const peerId = '00000000-0000-4000-8000-000000000002'
    const request = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          [[peerId], []]
            .map(
              (onlinePeerIds) =>
                `event: chat.presence\ndata: ${JSON.stringify({ onlinePeerIds })}\n\n`,
            )
            .join(''),
          { headers: { 'Content-Type': 'text/event-stream' } },
        ),
      )
    vi.stubGlobal('fetch', request)
    const done = listenChat(controller.signal, changed, vi.fn(), notice, {
      peerId,
      update,
    })
    await vi.advanceTimersByTimeAsync(0)
    expect(request.mock.calls[0][0]).toBe(`/api/chat/events?peerId=${peerId}`)
    expect(update.mock.calls).toEqual([[[peerId]], [[]]])
    expect(changed).not.toHaveBeenCalled()
    expect(notice).not.toHaveBeenCalled()
    controller.abort()
    await done
  })
  it('backs off persistent authorization failures after one credential refresh', async () => {
    const controller = new AbortController(),
      connection = vi.fn()
    const request = vi
      .fn()
      .mockImplementation(async () => new Response('', { status: 401 }))
    vi.stubGlobal('fetch', request)
    const done = listenChat(controller.signal, vi.fn(), connection)
    await vi.advanceTimersByTimeAsync(0)
    expect(request).toHaveBeenCalledTimes(2)
    expect(auth.refresh).toHaveBeenCalledTimes(1)
    expect(connection.mock.calls).toEqual([[false]])
    await vi.advanceTimersByTimeAsync(500)
    expect(request).toHaveBeenCalledTimes(3)
    expect(auth.refresh).toHaveBeenCalledTimes(1)
    controller.abort()
    await done
  })
  it('reports a failed connection and recovers on the next successful attempt', async () => {
    const stream = openStream(),
      controller = new AbortController(),
      connection = vi.fn()
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockRejectedValueOnce(new TypeError('offline'))
        .mockResolvedValueOnce(stream.response),
    )
    const done = listenChat(controller.signal, vi.fn(), connection)
    await vi.advanceTimersByTimeAsync(0)
    expect(connection.mock.calls).toEqual([[false]])
    await vi.advanceTimersByTimeAsync(500)
    expect(connection.mock.calls).toEqual([[false], [true]])
    controller.abort()
    stream.close()
    await done
    expect(connection.mock.calls).toEqual([[false], [true]])
  })

  it('renews a cleanly closed stream without reporting an outage', async () => {
    const stream = openStream(),
      controller = new AbortController(),
      connection = vi.fn()
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(
          new Response('event: chat.presence\ndata: {"onlinePeerIds":[]}\n\n', {
            headers: { 'Content-Type': 'text/event-stream' },
          }),
        )
        .mockResolvedValueOnce(stream.response),
    )
    const done = listenChat(controller.signal, vi.fn(), connection)
    await vi.advanceTimersByTimeAsync(500)
    expect(connection.mock.calls).toEqual([[true], [true]])
    controller.abort()
    stream.close()
    await done
  })

  it('refreshes expired credentials silently and stops without an error when leaving', async () => {
    const stream = openStream(),
      controller = new AbortController(),
      connection = vi.fn()
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(new Response('', { status: 401 }))
        .mockResolvedValueOnce(stream.response),
    )
    const done = listenChat(controller.signal, vi.fn(), connection)
    await vi.advanceTimersByTimeAsync(0)
    expect(auth.refresh).toHaveBeenCalledWith('access')
    expect(connection.mock.calls).toEqual([[true]])
    controller.abort()
    stream.close()
    await done
    expect(connection.mock.calls).toEqual([[true]])
  })

  it('attaches resolved reCAPTCHA headers when /chat/events verification is enabled', async () => {
    const stream = openStream(),
      controller = new AbortController(),
      connection = vi.fn(),
      request = vi.fn().mockResolvedValueOnce(stream.response)
    captcha.resolveHeaders.mockResolvedValue({
      action: 'read',
      headers: { 'X-Recaptcha-Proof': 'chat-read-proof' },
    })
    vi.stubGlobal('fetch', request)
    const done = listenChat(controller.signal, vi.fn(), connection)
    await vi.advanceTimersByTimeAsync(0)
    expect(captcha.resolveHeaders).toHaveBeenCalledWith('/chat/events', 'GET')
    expect(request.mock.calls[0]?.[1]?.headers).toMatchObject({
      Authorization: 'Bearer access',
      Accept: 'text/event-stream',
      'X-Recaptcha-Proof': 'chat-read-proof',
    })
    controller.abort()
    stream.close()
    await done
  })

  it('refreshes stale reCAPTCHA proof silently on 403 before reporting an outage', async () => {
    const stream = openStream(),
      controller = new AbortController(),
      connection = vi.fn()
    captcha.resolveHeaders
      .mockResolvedValueOnce({
        action: 'read',
        headers: { 'X-Recaptcha-Proof': 'stale-proof' },
      })
      .mockResolvedValueOnce({
        action: 'read',
        headers: { 'X-Recaptcha-Proof': 'fresh-proof' },
      })
    const request = vi
      .fn()
      .mockResolvedValueOnce(new Response('', { status: 403 }))
      .mockResolvedValueOnce(stream.response)
    vi.stubGlobal('fetch', request)
    const done = listenChat(controller.signal, vi.fn(), connection)
    await vi.advanceTimersByTimeAsync(0)
    expect(captcha.resolveHeaders.mock.calls).toEqual([
      ['/chat/events', 'GET'],
      ['/chat/events', 'GET', true],
    ])
    expect(connection.mock.calls).toEqual([[true]])
    controller.abort()
    stream.close()
    await done
  })
})
