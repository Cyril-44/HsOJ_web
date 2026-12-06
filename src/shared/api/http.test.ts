vi.mock('../domain/recaptcha-settings', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../domain/recaptcha-settings')>()
  return { ...actual, resolveRecaptchaPolicy: vi.fn(async () => null) }
})
vi.mock('./recaptcha', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./recaptcha')>()
  return { ...actual, recaptchaHeaders: vi.fn().mockResolvedValue({}) }
})
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AxiosError, AxiosHeaders, type AxiosAdapter, type InternalAxiosRequestConfig } from 'axios'
import { createIdempotencyKey, http } from './http'

const originalCryptoDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'crypto')
const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

function replaceCrypto(value: unknown) {
  Object.defineProperty(globalThis, 'crypto', {
    value,
    configurable: true,
  })
}

afterEach(() => {
  if (originalCryptoDescriptor) {
    Object.defineProperty(globalThis, 'crypto', originalCryptoDescriptor)
  }
})

describe('createIdempotencyKey', () => {
  it('creates RFC 4122 version-4 keys when randomUUID is unavailable', () => {
    replaceCrypto({ getRandomValues: globalThis.crypto.getRandomValues.bind(globalThis.crypto) })

    expect(createIdempotencyKey()).toMatch(uuidPattern)
  })

  it('creates keys even in environments without Web Crypto', () => {
    replaceCrypto(undefined)

    const keys = Array.from({ length: 100 }, () => createIdempotencyKey())
    expect(keys[0]).toMatch(uuidPattern)
    expect(new Set(keys).size).toBe(keys.length)
  })
})

describe('http client defaults', () => {
  it('disables unused XSRF cookie lookups', () => {
    expect(http.defaults.withXSRFToken).toBe(false)
  })
})

/* ---------------------------------------------------------------------------
 * 401 → refresh → retry 流程：单飞轮换 + 会话保留语义。
 * ------------------------------------------------------------------------- */

type RecordedCall = { path: string; config: InternalAxiosRequestConfig }

function stubStorage() {
  const store = new Map<string, string>()
  Object.defineProperty(globalThis, 'localStorage', {
    value: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
      clear: () => store.clear(),
    },
    configurable: true,
  })
  return store
}

function installAdapter(handler: (call: RecordedCall) => { status: number; body: unknown }) {
  const calls: RecordedCall[] = []
  const adapter: AxiosAdapter = async (config) => {
    const url = String(config.url ?? '')
    calls.push({ path: url, config: config as InternalAxiosRequestConfig })
    const reply = handler({ path: url, config: config as InternalAxiosRequestConfig })
    const response = {
      status: reply.status,
      data: reply.body,
      statusText: '',
      headers: new AxiosHeaders(),
      config,
      request: {},
    } as unknown as import('axios').AxiosResponse
    // 自定义适配器需自行执行 settle 语义：非 2xx 以 AxiosError 拒绝，
    // 否则 axios 会把 401 当成已解决的响应，拦截器不会触发。
    if (reply.status < 200 || reply.status >= 300) {
      throw new AxiosError(
        'Request failed with status code ' + reply.status,
        String(reply.status),
        config,
        {},
        response,
      )
    }
    return response
  }
  http.defaults.adapter = adapter
  return calls
}

describe('401 refresh retry', () => {
  let storage: Map<string, string>
  const originalAdapter = http.defaults.adapter

  beforeEach(() => {
    storage = stubStorage()
    storage.set('oj.accessToken', 'stale-token')
    // 请求拦截器用 window.location.origin 解析相对 baseURL（node 测试环境没有）。
    Object.defineProperty(globalThis, 'window', {
      value: { location: { origin: 'http://localhost:5173' } },
      configurable: true,
    })
  })

  afterEach(() => {
    http.defaults.adapter = originalAdapter
    // @ts-expect-error 恢复被 stub 的全局（node 环境原本没有）。
    delete globalThis.localStorage
    // @ts-expect-error 同上。
    delete globalThis.window
  })

  it('并发 401 只触发一次 refresh（单飞轮换）并重放成功', async () => {
    const calls = installAdapter(({ path }) => {
      if (path === '/auth/refresh')
        return { status: 200, body: { data: { accessToken: 'fresh-token' } } }
      // 带 stale token 的请求 401，fresh token 的 200。
      const auth = lastAuthorization(calls, path)
      return auth === 'Bearer fresh-token'
        ? { status: 200, body: { data: { items: [] } } }
        : { status: 401, body: { error: { code: 'unauthorized' } } }
    })

    const [a, b] = await Promise.all([
      http.get('/submissions'),
      http.get('/teams'),
    ])
    expect(a.status).toBe(200)
    expect(b.status).toBe(200)
    expect(calls.filter((c) => c.path === '/auth/refresh')).toHaveLength(1)
    expect(storage.get('oj.accessToken')).toBe('fresh-token')
  })

  it('refresh 被拒（401）才清除会话', async () => {
    const calls = installAdapter(({ path }) => {
      if (path === '/auth/refresh')
        return { status: 401, body: { error: { code: 'unauthorized' } } }
      return { status: 401, body: { error: { code: 'unauthorized' } } }
    })
    void calls

    await expect(http.get('/submissions')).rejects.toMatchObject({
      response: { status: 401 },
    })
    expect(storage.has('oj.accessToken')).toBe(false)
  })

  it('refresh 瞬时失败（网络错误）保留会话，不清 token', async () => {
    const calls = installAdapter(({ path }) => {
      if (path === '/auth/refresh') throw new Error('network down')
      return { status: 401, body: { error: { code: 'unauthorized' } } }
    })
    void calls

    await expect(http.get('/submissions')).rejects.toBeTruthy()
    expect(storage.get('oj.accessToken')).toBe('stale-token')
  })
})

/* ---------------------------------------------------------------------------
 * 懒刷新与跨标签协调。
 * ------------------------------------------------------------------------- */

const b64url = (value: object): string =>
  btoa(JSON.stringify(value))
    .replace(/=+$/, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')

function jwtWithExp(expSeconds: number): string {
  return `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url({
    exp: expSeconds,
  })}.signature`
}

describe('懒刷新与跨标签协调', () => {
  let storage: Map<string, string>
  const originalAdapter = http.defaults.adapter

  beforeEach(() => {
    storage = stubStorage()
    Object.defineProperty(globalThis, 'window', {
      value: { location: { origin: 'http://localhost:5173' } },
      configurable: true,
    })
  })

  afterEach(() => {
    http.defaults.adapter = originalAdapter
    // @ts-expect-error 恢复被 stub 的全局（node 环境原本没有）。
    delete globalThis.localStorage
    // @ts-expect-error 同上。
    delete globalThis.window
  })

  it('access 过期时请求前先懒刷新，不产生必败的 401 请求', async () => {
    storage.set('oj.accessToken', jwtWithExp(Math.floor(Date.now() / 1000) - 60))
    let refreshCalls = 0
    const calls = installAdapter(({ path, config }) => {
      if (path === '/auth/refresh') {
        refreshCalls += 1
        return { status: 200, body: { data: { accessToken: 'fresh-token' } } }
      }
      // 请求拦截器必须在发出前带上新 token；过期 token 一律拒绝。
      const auth = config.headers?.Authorization
      if (auth !== 'Bearer fresh-token')
        return { status: 401, body: { error: { code: 'unauthorized' } } }
      void path
      return { status: 200, body: { data: { items: [] } } }
    })

    const response = await http.get('/submissions')
    expect(response.status).toBe(200)
    expect(refreshCalls).toBe(1)
    // 只发出一次业务请求（无 401 后的重放）。
    expect(calls.filter((c) => c.path === '/submissions')).toHaveLength(1)
  })

  it('system-reserved session endpoints skip CAPTCHA policy bootstrap', async () => {
    const { resolveRecaptchaPolicy } = await import(
      '../domain/recaptcha-settings'
    )
    vi.mocked(resolveRecaptchaPolicy).mockClear()
    const calls = installAdapter(() => ({
      status: 200,
      body: { data: { loggedOut: true } },
    }))

    await expect(http.post('/auth/logout')).resolves.toMatchObject({ status: 200 })
    expect(calls.map((call) => call.path)).toEqual(['/auth/logout'])
    expect(resolveRecaptchaPolicy).not.toHaveBeenCalled()
  })

  it('过期 access 遇到临时断网不清会话，也不发送失效的业务请求', async () => {
    const expired = jwtWithExp(Math.floor(Date.now() / 1000) - 60)
    storage.set('oj.accessToken', expired)
    const calls = installAdapter(({ path }) => {
      if (path === '/auth/refresh') throw new Error('temporarily offline')
      throw new Error('business request must wait for a valid token')
    })
    await expect(http.get('/auth/me')).rejects.toThrow('temporarily offline')
    expect(storage.get('oj.accessToken')).toBe(expired)
    expect(calls.map((call) => call.path)).toEqual(['/auth/refresh'])
  })

  it('刷新 Cookie 确认过期时同步清除会话并通知界面', async () => {
    storage.set('oj.accessToken', jwtWithExp(Math.floor(Date.now() / 1000) - 60))
    const dispatch = vi.fn()
    Object.assign(window, { dispatchEvent: dispatch })
    installAdapter(() => ({ status: 401, body: { error: { code: 'unauthorized' } } }))
    await expect(http.get('/auth/me')).rejects.toMatchObject({ response: { status: 401 } })
    expect(storage.has('oj.accessToken')).toBe(false)
    expect(dispatch).toHaveBeenCalledOnce()
    expect(dispatch.mock.calls[0][0].type).toBe('oj:session-expired')
  })

  it('其他标签持锁刷新时等待并直接采用新 token，不再消耗刷新 cookie', async () => {
    storage.set('oj.accessToken', jwtWithExp(Math.floor(Date.now() / 1000) - 60))
    storage.set(
      'oj.refresh.lock',
      JSON.stringify({ owner: 'other-tab', at: Date.now() }),
    )
    let refreshCalls = 0
    installAdapter(({ path }) => {
      if (path === '/auth/refresh') {
        refreshCalls += 1
        return { status: 200, body: { data: { accessToken: 'should-not-happen' } } }
      }
      return { status: 200, body: { data: { items: [] } } }
    })
    // 500ms 后模拟另一标签完成刷新：写入新 token 并释放锁。
    const finisher = setTimeout(() => {
      storage.set('oj.accessToken', 'fresh-token')
      storage.delete('oj.refresh.lock')
    }, 500)

    try {
      const response = await http.get('/submissions')
      expect(response.status).toBe(200)
      expect(refreshCalls).toBe(0)
      expect(storage.get('oj.accessToken')).toBe('fresh-token')
    } finally {
      clearTimeout(finisher)
    }
  })
})

/** 找到同路径最近一次请求的 Authorization 头。 */
function lastAuthorization(calls: RecordedCall[], path: string): string | undefined {
  for (let i = calls.length - 1; i >= 0; i -= 1) {
    if (calls[i].path === path) {
      const value = calls[i].config.headers?.Authorization
      return typeof value === 'string' ? value : undefined
    }
  }
  return undefined
}

/* ---------------------------------------------------------------------------
 * getApiErrorMessage：错误码本地化目录 + details 定位 + 未知码回退。
 * ------------------------------------------------------------------------- */

function axiosErrorWith(status: number, body: unknown, url = '/problems'): AxiosError {
  const config = { headers: new AxiosHeaders(), url } as InternalAxiosRequestConfig
  return new AxiosError('Request failed', 'ERR', config, {}, {
    status,
    data: body,
    statusText: '',
    headers: new AxiosHeaders(),
    config,
  } as unknown as import('axios').AxiosResponse)
}

describe('getApiErrorMessage 错误码目录', () => {
  it('已知错误码走本地化目录，不展示后端英文 message', async () => {
    const { getApiErrorMessage } = await import('./http')
    const error = axiosErrorWith(409, {
      error: { code: 'slug_exists', message: 'slug already exists' },
    })
    const message = getApiErrorMessage(error)
    expect(message).not.toContain('already exists')
    expect(message.length).toBeGreaterThan(0)
  })

  it('details.field / fields / reason 追加定位信息', async () => {
    const { getApiErrorMessage } = await import('./http')
    const single = getApiErrorMessage(
      axiosErrorWith(400, {
        error: { code: 'invalid_input', message: 'bad', details: { field: 'slug', reason: 'pattern' } },
      }),
    )
    expect(single).toContain('slug')
    const multi = getApiErrorMessage(
      axiosErrorWith(400, {
        error: { code: 'invalid_input', message: 'bad', details: { fields: ['email', 'password'] } },
      }),
    )
    expect(multi).toContain('email')
    expect(multi).toContain('password')
    const archive = getApiErrorMessage(
      axiosErrorWith(400, {
        error: {
          code: 'invalid_contest_archive',
          message: 'bad archive',
          details: {
            reason: 'archive_invalid_layout',
            path: 'Alice/foo.cpp',
            expected: ['A', 'B'],
          },
        },
      }),
    )
    expect(archive).toContain('Alice/foo.cpp')
    expect(archive).toContain('A, B')
    expect(archive).not.toContain('bad archive')
  })

  it('鉴权端点上的 401 按语境显示凭据错误，而非会话过期', async () => {
    const { getApiErrorMessage } = await import('./http')
    const { i18n } = await import('../i18n')
    const session = getApiErrorMessage(
      axiosErrorWith(401, { error: { code: 'unauthorized', message: 'authentication required' } }),
    )
    const login = getApiErrorMessage(
      axiosErrorWith(401, { error: { code: 'unauthorized', message: 'invalid credentials' } }, '/auth/login'),
    )
    const changePassword = getApiErrorMessage(
      axiosErrorWith(401, { error: { code: 'unauthorized', message: 'current password is incorrect' } }, '/auth/password'),
    )
    // 登录/改密失败 ≠ 会话过期：各自落到专用词条，且与会话文案不同。
    expect(login).toBe(String(i18n.global.t('auth.invalidCredentials')))
    expect(changePassword).toBe(String(i18n.global.t('auth.currentPasswordIncorrect')))
    expect(login).not.toBe(session)
    expect(changePassword).not.toBe(session)
  })

  it('未知错误码展示通用文案 + 机器码，不展示英文 message', async () => {
    const { getApiErrorMessage } = await import('./http')
    const message = getApiErrorMessage(
      axiosErrorWith(418, {
        error: { code: 'some_future_code', message: 'developer prose' },
      }),
    )
    expect(message).toContain('some_future_code')
    expect(message).not.toContain('developer prose')
  })
})
