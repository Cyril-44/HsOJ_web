import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('../../shared/api/http', () => ({
  apiBaseUrl: 'https://api.test',
  createIdempotencyKey: () => 'same-request-key',
}))
vi.mock('../../shared/domain/useRecaptcha', () => ({
  ensureRecaptchaV3Token: vi.fn(),
}))
import { ensureRecaptchaV3Token } from '../../shared/domain/useRecaptcha'
import {
  fileApi,
  assertFileContent,
  assertUploadSize,
  binaryContent,
  fileRequest,
} from './api'
import {
  clearFileResources,
  createResourceUrl,
  resourceGeneration,
} from '../../shared/files/resources'
const id = '00000000-0000-4000-8000-000000000001'
const captcha = vi.mocked(ensureRecaptchaV3Token)
const fetchMock = vi.fn()
function json(data: unknown, status = 200) {
  return new Response(JSON.stringify({ data }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}
function failure(status: number, code: string) {
  return new Response(JSON.stringify({ error: { code } }), { status })
}
beforeEach(() => {
  let token: string | null = 'user-a'
  vi.stubGlobal('localStorage', {
    getItem: () => token,
    removeItem: () => {
      token = null
    },
    setItem: (_key: string, value: string) => {
      token = value
    },
  })
  vi.stubGlobal('window', { dispatchEvent: vi.fn() })
  vi.stubGlobal('fetch', fetchMock)
  fetchMock.mockReset()
  captcha.mockReset()
  let count = 0
  captcha.mockImplementation(async (action) => `${action}-${++count}`)
})
afterEach(() => {
  clearFileResources()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})
describe('authenticated file transport', () => {
  it.each(['assets', 'userdata', 'testdata'] as const)(
    'rejects anonymous %s access before network or CAPTCHA',
    async (category) => {
      localStorage.removeItem('oj.accessToken')
      await expect(fileApi.blob(id, category)).rejects.toMatchObject({
        status: 401,
      })
      expect(fetchMock).not.toHaveBeenCalled()
      expect(captcha).not.toHaveBeenCalled()
    },
  )
  it('uploads binary assets with auth and no CAPTCHA', async () => {
    fetchMock.mockResolvedValue(json({ id, category: 'assets' }, 201))
    const file = new File([new Uint8Array([0, 255, 1])], 'a.png', {
      type: 'image/png',
    })
    const content = await binaryContent(file)
    await fileApi.upload({
      category: 'assets',
      contentType: file.type,
      ...content,
    })
    const options = fetchMock.mock.calls[0][1]
    expect(options.headers.Authorization).toBe('Bearer user-a')
    expect(JSON.parse(options.body)).toEqual({
      category: 'assets',
      contentType: 'image/png',
      contentBase64: 'AP8B',
    })
    expect(captcha).not.toHaveBeenCalled()
  })
  it('loads assets without CAPTCHA and gives every protected download a new token', async () => {
    fetchMock.mockImplementation(async (url: string) =>
      url.endsWith('download-url')
        ? json({
            fileId: id,
            category: 'userdata',
            url: `/files/${id}/raw`,
            expiresIn: 0,
          })
        : new Response('bytes'),
    )
    await fileApi.blob(id, 'assets')
    expect(captcha).not.toHaveBeenCalled()
    await fileApi.pointer(id, 'userdata')
    await fileApi.blob(id, 'userdata')
    expect(captcha.mock.calls).toEqual([['file_download'], ['file_download']])
    expect(fetchMock.mock.calls[1][1].headers['X-Recaptcha-Token']).not.toBe(
      fetchMock.mock.calls[2][1].headers['X-Recaptcha-Token'],
    )
    expect(fetchMock.mock.calls.every(([url]) => !url.includes('?'))).toBe(true)
  })
  it('does not retry ownership or permission failures', async () => {
    fetchMock.mockResolvedValue(failure(403, 'forbidden'))
    await expect(fileApi.blob(id, 'userdata')).rejects.toMatchObject({
      status: 403,
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(captcha).toHaveBeenCalledTimes(1)
  })
  it('retries only CAPTCHA rejection once, preserving body and idempotency key', async () => {
    const attempts: { body: string; key: string; token: string }[] = []
    fetchMock.mockImplementation(async (_url, options) => {
      attempts.push({
        body: options.body,
        key: options.headers['Idempotency-Key'],
        token: options.headers['X-Recaptcha-Token'],
      })
      return attempts.length === 1
        ? failure(403, 'recaptcha_failed')
        : json({ id }, 201)
    })
    await fileApi.upload({
      category: 'testdata',
      problemSlug: 'a',
      content: '123',
    })
    expect(attempts).toHaveLength(2)
    expect(attempts[0].body).toBe(attempts[1].body)
    expect(attempts[0].key).toBe(attempts[1].key)
    expect(attempts[0].token).not.toBe(attempts[1].token)
    expect(captcha.mock.calls).toEqual([['file_write'], ['file_write']])
  })
  it('uses file_read for policy history and file_write for append-only changes', async () => {
    fetchMock.mockImplementation(async () =>
      json({ fileId: id, allowed: false, revisions: [] }),
    )
    await fileApi.policy(id)
    await fileApi.setPolicy(id, true, 'enable')
    await fileApi.setPolicy(id, false, 'restore denial')
    expect(captcha.mock.calls).toEqual([
      ['file_read'],
      ['file_write'],
      ['file_write'],
    ])
    expect(JSON.parse(fetchMock.mock.calls[2][1].body)).toEqual({
      allowed: false,
      reason: 'restore denial',
    })
  })
  it.each([401, 404, 503])(
    'reports %s without anonymous fallback or retry',
    async (status) => {
      fetchMock.mockResolvedValue(failure(status, 'error'))
      await expect(fileApi.blob(id, 'testdata')).rejects.toMatchObject({
        status,
      })
      expect(fetchMock).toHaveBeenCalledTimes(1)
    },
  )
  it('releases resources and rejects in-flight responses on session change', async () => {
    const revoke = vi.spyOn(URL, 'revokeObjectURL')
    const url = createResourceUrl(new Blob(['old user']))
    const previousGeneration = resourceGeneration.value
    let finish!: (response: Response) => void
    fetchMock.mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          finish = resolve
        }),
    )
    const pending = fileRequest(`/files/${id}/raw`)
    clearFileResources()
    localStorage.setItem('oj.accessToken', 'user-b')
    finish(new Response('old user bytes'))
    await expect(pending).rejects.toMatchObject({ code: 'session_changed' })
    expect(revoke).toHaveBeenCalledWith(url)
    expect(resourceGeneration.value).toBeGreaterThan(previousGeneration)
  })
})
describe('upload boundaries', () => {
  it('enforces exactly one content field, including empty text', () => {
    expect(() => assertFileContent({ content: '' })).not.toThrow()
    expect(() =>
      assertFileContent({ content: '', contentBase64: '' }),
    ).toThrow()
    expect(() => assertFileContent({})).toThrow()
    expect(() =>
      assertFileContent({ content: 'a', contentBase64: 123 }),
    ).toThrow()
    expect(() =>
      assertFileContent({ contentBase64: 'data:image/png;base64,AP8B' }),
    ).toThrow()
    expect(() => assertFileContent({ contentBase64: 'AP8B' })).not.toThrow()
  })
  it('counts serialized UTF-8 bytes including JSON escaping and metadata', () => {
    expect(() => assertUploadSize({ content: '中'.repeat(700000) })).toThrow()
    expect(() => assertUploadSize({ content: '\n'.repeat(1100000) })).toThrow()
    expect(() =>
      assertUploadSize({ contentBase64: 'a'.repeat(2 * 1024 * 1024) }),
    ).toThrow()
  })
})
