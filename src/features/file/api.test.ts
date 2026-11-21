vi.mock('../../shared/domain/recaptcha-settings', () => ({
  resolveRecaptchaPolicy: vi.fn(async (path, method) =>
    path.includes('/problems/') && path.endsWith('/files')
      ? 'problem_write'
      : path.startsWith('/personal/files/')
        ? path.endsWith('/download-batch') ? 'file_download' : null
        : path === '/personal/files' || path.startsWith('/assets/')
          ? null
          : method === 'GET' ? 'file_download' : 'file_write',
  ),
}))
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AxiosError, AxiosHeaders } from 'axios'
vi.mock('../../shared/api/http', () => ({
  apiBaseUrl: 'https://api.test',
  createIdempotencyKey: () => 'same-request-key',
  getValidAccessToken: vi.fn(),
  refreshAccessToken: vi.fn(),
}))
import { getValidAccessToken, refreshAccessToken } from '../../shared/api/http'
vi.mock('../../shared/domain/useRecaptcha', () => ({
  ensureRecaptchaV3Token: vi.fn(),
}))
import { resolveRecaptchaPolicy } from '../../shared/domain/recaptcha-settings'
import { ensureRecaptchaV3Token } from '../../shared/domain/useRecaptcha'
import {
  fileApi,
  assertFileContent,
  assertUploadSize,
  binaryContent,
  fileRequest,
  multipartJson,
  UPLOAD_TIMEOUT_MS,
  isValidImportUrl,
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
  vi.mocked(getValidAccessToken)
    .mockReset()
    .mockImplementation(async () => localStorage.getItem('oj.accessToken'))
  vi.mocked(refreshAccessToken)
    .mockReset()
    .mockImplementation(async () => {
      throw new AxiosError('expired', '401', undefined, undefined, {
        status: 401,
        data: {},
        statusText: '',
        headers: new AxiosHeaders(),
        config: { headers: new AxiosHeaders() },
      })
    })
  vi.mocked(resolveRecaptchaPolicy)
    .mockReset()
    .mockImplementation(async (path, method) =>
      path.includes('/problems/') && path.endsWith('/files')
        ? 'problem_write'
        : path.startsWith('/personal/files/')
          ? path.endsWith('/download-batch') ? 'file_download' : null
          : path === '/personal/files' || path.startsWith('/assets/')
            ? null
            : method === 'GET' ? 'file_download' : 'file_write',
    )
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
  it('skips Google verification for a disabled protected download', async () => {
    vi.mocked(resolveRecaptchaPolicy).mockResolvedValue(null)
    fetchMock.mockResolvedValue(new Response('testdata'))
    await fileApi.blob(id, 'testdata')
    expect(captcha).not.toHaveBeenCalled()
    expect(
      fetchMock.mock.calls[0]![1].headers['X-Recaptcha-Token'],
    ).toBeUndefined()
  })

  it('renews a rejected access token instead of logging out, preserving the upload and request key', async () => {
    const token = (exp: number) =>
      `header.${btoa(JSON.stringify({ sub: 'same-user', exp }))}.signature`
    const old = token(Math.floor(Date.now() / 1000) - 60)
    const fresh = token(Math.floor(Date.now() / 1000) + 3600)
    localStorage.setItem('oj.accessToken', old)
    const attempts: Array<{
      auth: string
      body: string
      key: string
      captcha: string
    }> = []
    vi.mocked(refreshAccessToken).mockImplementation(async () => {
      localStorage.setItem('oj.accessToken', fresh)
      return fresh
    })
    fetchMock.mockImplementation(async (_url, options) => {
      attempts.push({
        auth: options.headers.Authorization,
        body: options.body,
        key: options.headers['Idempotency-Key'],
        captcha: options.headers['X-Recaptcha-Token'],
      })
      return attempts.length === 1
        ? failure(401, 'unauthorized')
        : json({ id }, 201)
    })
    vi.mocked(resolveRecaptchaPolicy).mockResolvedValue('file_write')
    await fileApi.upload({
      category: 'testdata',
      problemSlug: 'a',
      content: '123',
    })
    expect(attempts).toHaveLength(2)
    expect(attempts[1].auth).toBe(`Bearer ${fresh}`)
    expect(attempts[1].body).toBe(attempts[0].body)
    expect(attempts[1].key).toBe(attempts[0].key)
    expect(attempts[1].captcha).not.toBe(attempts[0].captcha)
    expect(localStorage.getItem('oj.accessToken')).toBe(fresh)
  })

  it('allows an asset download to finish after renewal in the same account', async () => {
    const token = (exp: number) =>
      `header.${btoa(JSON.stringify({ sub: 'same-user', exp }))}.signature`
    localStorage.setItem('oj.accessToken', token(1))
    vi.mocked(getValidAccessToken).mockImplementation(async () => {
      const fresh = token(Math.floor(Date.now() / 1000) + 3600)
      localStorage.setItem('oj.accessToken', fresh)
      return fresh
    })
    fetchMock.mockResolvedValue(new Response('asset'))
    expect(await (await fileApi.blob(id, 'assets')).text()).toBe('asset')
    expect(fetchMock).toHaveBeenCalledOnce()
  })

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
    expect(fetchMock.mock.calls[0][0]).toBe(`https://api.test/personal/files/${id}/raw`)
    await fileApi.pointer(id)
    await fileApi.blob(id, 'userdata')
    expect(captcha).not.toHaveBeenCalled()
    expect(fetchMock.mock.calls[1][1].headers['X-Recaptcha-Token']).toBeUndefined()
    expect(fetchMock.mock.calls[2][1].headers['X-Recaptcha-Token']).toBeUndefined()
    expect(fetchMock.mock.calls.every(([url]) => !url.includes('?'))).toBe(true)
  })
  it('does not retry ownership or permission failures', async () => {
    fetchMock.mockResolvedValue(failure(403, 'forbidden'))
    await expect(fileApi.blob(id, 'userdata')).rejects.toMatchObject({
      status: 403,
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(captcha).not.toHaveBeenCalled()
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
    vi.mocked(resolveRecaptchaPolicy).mockResolvedValue('file_write')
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
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce())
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
describe('link import', () => {
  it('loads configured domains through the authenticated no-store file API without CAPTCHA', async () => {
    fetchMock.mockResolvedValue(json({ domains: ['uploads.customer.example'] }))
    await expect(fileApi.importDomains()).resolves.toEqual(['uploads.customer.example'])
    const [url, options] = fetchMock.mock.calls[0]
    expect(url).toBe('https://api.test/personal/files/import/domains')
    expect(options.headers.Authorization).toBe('Bearer user-a')
    expect(options.cache).toBe('no-store')
    expect(options.headers['X-Recaptcha-Token']).toBeUndefined()
    expect(captcha).not.toHaveBeenCalled()
  })
  it('accepts valid HTTPS URLs for configured custom domains', () => {
    for (const url of [
      'https://0x0.st/abcXYZ',
      'https://pixeldrain.com/u/abc',
      'https://pixeldrain.com/l/abc',
      'https://file.io/abc',
      'https://s.ee/abc',
      'https://tmpfile.link/d/abc',
      'https://d3.tfdl.net/a/b',
      'https://zip4.tempfilestorage.link/public/2026-10-20/540beb4b-a4ba-49a8-b45e-3a97a7c4bc94/space_schemes_organizer_draft_v1.zip',
      'https://new-host.customer.example/file.zip',
      'https://CUSTOMER.EXAMPLE./file.zip',
    ])
      expect(isValidImportUrl(url), url).toBe(true)
    for (const url of [
      'http://0x0.st/abcXYZ',
      'https://user:password@zip4.tempfilestorage.link/a',
      'https://zip4.tempfilestorage.link:444/a',
      'not a url',
      '',
    ])
      expect(isValidImportUrl(url), url).toBe(false)
  })
  it('rejects malformed URLs locally without network or CAPTCHA', async () => {
    const error = await fileApi
      .importFile({ category: 'assets', url: 'http://evil.example/a' })
      .catch((cause) => cause)
    expect(error.code).toBe('import_invalid_url')
    expect(error.message).toMatch(/https/i)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(captcha).not.toHaveBeenCalled()
  })
  it('posts testdata imports without a route CAPTCHA and relaxes the timeout', async () => {
    fetchMock.mockResolvedValue(json({ id, category: 'testdata' }, 201))
    await fileApi.importFile({
      category: 'testdata',
      problemSlug: 'sum',
      url: 'https://new-provider.customer.example/u/abc',
    })
    const [url, options] = fetchMock.mock.calls[0]
    expect(url).toBe('https://api.test/personal/files/import')
    expect(JSON.parse(options.body)).toEqual({
      category: 'testdata',
      problemSlug: 'sum',
      url: 'https://new-provider.customer.example/u/abc',
    })
    expect(options.headers.Authorization).toBe('Bearer user-a')
    expect(options.headers['Idempotency-Key']).toBe('same-request-key')
    expect(options.headers['X-Recaptcha-Token']).toBeUndefined()
    expect(captcha).not.toHaveBeenCalled()
    expect(options.signal).toBeInstanceOf(AbortSignal)
  })
  it('imports assets without CAPTCHA', async () => {
    fetchMock.mockResolvedValue(json({ id, category: 'assets' }, 201))
    await fileApi.importFile({
      category: 'assets',
      url: 'https://0x0.st/abc',
      name: 'data.zip',
      contentType: 'application/zip',
    })
    expect(captcha).not.toHaveBeenCalled()
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      category: 'assets',
      url: 'https://0x0.st/abc',
      name: 'data.zip',
      contentType: 'application/zip',
    })
  })
  it('surfaces import_* failures with catalog messages and no retry', async () => {
    fetchMock.mockResolvedValue(failure(400, 'import_html_page'))
    await expect(
      fileApi.importFile({ category: 'assets', url: 'https://s.ee/abc' }),
    ).rejects.toMatchObject({ code: 'import_html_page' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(captcha).not.toHaveBeenCalled()
  })
})

describe('multipart upload transport', () => {
  function xhrResponses(responses: Array<{ status: number; body: string }>) {
    const sent: Array<{
      headers: Record<string, string>
      form: FormData
      timeout: number
    }> = []
    class FakeXHR {
      status = 0
      responseText = ''
      timeout = 0
      upload = {}
      headers: Record<string, string> = {}
      onload?: () => void
      open() {}
      setRequestHeader(name: string, value: string) {
        this.headers[name] = value
      }
      getResponseHeader() {
        return null
      }
      send(form: FormData) {
        sent.push({ headers: this.headers, form, timeout: this.timeout })
        const next = responses.shift()!
        this.status = next.status
        this.responseText = next.body
        queueMicrotask(() => this.onload?.())
      }
    }
    vi.stubGlobal('XMLHttpRequest', FakeXHR)
    return sent
  }
  it('applies disabled subitems to multipart uploads as well as JSON requests', async () => {
    vi.mocked(resolveRecaptchaPolicy).mockResolvedValue(null)
    const sent = xhrResponses([
      { status: 201, body: JSON.stringify({ data: { items: [] } }) },
    ])
    await multipartJson('/problems/sum/files', new FormData())
    expect(sent[0]!.timeout).toBe(UPLOAD_TIMEOUT_MS)
    expect(captcha).not.toHaveBeenCalled()
    expect(sent[0]!.headers['X-Recaptcha-Token']).toBeUndefined()
    expect(resolveRecaptchaPolicy).toHaveBeenCalledWith(
      '/problems/sum/files',
      'POST',
      { force: false, exempt: undefined },
    )
  })
  it('verifies once for a whole batch and handles HTML 413 without retrying', async () => {
    const sent = xhrResponses([
      { status: 413, body: '<html><h1>Too large</h1></html>' },
    ])
    const form = new FormData()
    for (let index = 0; index < 30; index++)
      form.append('file', new File(['x'], `${index}.in`))
    await expect(
      multipartJson('/problems/sum/files', form),
    ).rejects.toMatchObject({ status: 413, code: 'request_too_large' })
    expect(sent).toHaveLength(1)
    expect(captcha.mock.calls).toEqual([['problem_write']])
  })
  it('retries an explicit CAPTCHA rejection once with the same selection and fresh token', async () => {
    const sent = xhrResponses([
      { status: 403, body: '{"error":{"code":"recaptcha_failed"}}' },
      { status: 201, body: '{"data":{"items":[]}}' },
    ])
    const form = new FormData()
    await multipartJson('/problems/sum/files', form)
    expect(sent.map((request) => request.form)).toEqual([form, form])
    expect(sent[0].headers['X-Recaptcha-Token']).not.toBe(
      sent[1].headers['X-Recaptcha-Token'],
    )
    expect(captcha).toHaveBeenCalledTimes(2)
  })
  it('does not replay a partially committed storage failure', async () => {
    const items = [{ id, path: 'first.in' }]
    const sent = xhrResponses([
      {
        status: 503,
        body: JSON.stringify({
          error: { code: 'storage_error', details: { items } },
        }),
      },
    ])
    await expect(
      multipartJson('/problems/sum/files', new FormData()),
    ).rejects.toMatchObject({ code: 'storage_error', details: { items } })
    expect(sent).toHaveLength(1)
  })
})
