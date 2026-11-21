import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('./useRecaptcha', () => ({
  isRecaptchaV2Configured: () => true,
  isRecaptchaV3Configured: () => true,
}))
import {
  isFixedRecaptchaExempt,
  loadRecaptchaSettings,
  recaptchaSettings,
  resolveRecaptchaPolicy,
  setRecaptchaSettings,
  type RecaptchaSettings,
} from './recaptcha-settings'
const fixture = (): RecaptchaSettings => ({
  deploymentEnabled: true,
  revision: {
    id: 'r',
    revisionNo: 2,
    changedBy: 'u',
    createdAt: '',
    reason: '',
    enabled: { problem_list: false, submission: true, login: false },
  },
  catalog: [
    {
      operationId: 'problem_list',
      family: 'search',
      method: 'GET',
      path: '/problems',
      captcha: {
        action: 'search',
        version: 3,
        defaultEnabled: true,
        availability: 'available',
      },
    },
    {
      operationId: 'submission',
      family: 'judge',
      method: 'POST',
      path: '/submissions',
      captcha: {
        action: 'submission',
        version: 3,
        defaultEnabled: true,
        availability: 'available',
      },
    },
    {
      operationId: 'login',
      family: 'account',
      method: 'POST',
      path: '/auth/login',
      captcha: {
        action: 'auth',
        version: 2,
        defaultEnabled: true,
        availability: 'available',
      },
    },
  ],
})
beforeEach(() => {
  recaptchaSettings.value = undefined
  vi.unstubAllGlobals()
})
describe('server-owned verification policy', () => {
  it('skips policy bootstrap only for the five system-reserved endpoints', async () => {
    const fetcher = vi.fn()
    vi.stubGlobal('fetch', fetcher)
    for (const [method, path] of [
      ['GET', '/healthz'],
      ['GET', '/auth/recaptcha-policy'],
      ['POST', '/auth/recaptcha/read'],
      ['POST', '/auth/refresh'],
      ['POST', '/auth/logout'],
    ] as const) {
      expect(isFixedRecaptchaExempt(path, method)).toBe(true)
      expect(await resolveRecaptchaPolicy(path, method)).toBeNull()
    }
    expect(isFixedRecaptchaExempt('/auth/me', 'GET')).toBe(false)
    expect(isFixedRecaptchaExempt('/personal/files', 'POST')).toBe(false)
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('loads once for concurrent transports, skips disabled operations and preserves V2', async () => {
    const fetcher = vi
      .fn()
      .mockImplementation(
        async () => new Response(JSON.stringify({ data: fixture() })),
      )
    vi.stubGlobal('fetch', fetcher)
    expect(
      await Promise.all([
        resolveRecaptchaPolicy('/problems?page=2', 'GET'),
        resolveRecaptchaPolicy('/submissions', 'post'),
      ]),
    ).toEqual([null, 'submission'])
    expect(fetcher).toHaveBeenCalledOnce()
    expect(await resolveRecaptchaPolicy('/auth/login', 'POST')).toBeNull()
    expect(await resolveRecaptchaPolicy('/unknown', 'POST')).toBeNull()
  })
  it('fails closed on bootstrap failure and permits a subsequent retry', async () => {
    const fetcher = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: fixture() })))
    vi.stubGlobal('fetch', fetcher)
    await expect(
      resolveRecaptchaPolicy('/submissions', 'post'),
    ).rejects.toThrow('offline')
    expect(await resolveRecaptchaPolicy('/submissions', 'post')).toBe(
      'submission',
    )
    expect(fetcher).toHaveBeenCalledTimes(2)
  })
  it('rechecks a cached enabled policy before acquiring tokens when another tab disabled it', async () => {
    const stale = fixture()
    stale.revision.enabled.problem_list = true
    setRecaptchaSettings(stale)
    const fetcher = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ data: fixture() })))
    vi.stubGlobal('fetch', fetcher)
    expect(
      await Promise.all(
        Array.from({ length: 20 }, () =>
          resolveRecaptchaPolicy('/problems', 'GET'),
        ),
      ),
    ).toEqual(Array(20).fill(null))
    expect(fetcher).toHaveBeenCalledOnce()
    await expect(resolveRecaptchaPolicy('/problems', 'GET')).resolves.toBeNull()
    expect(fetcher).toHaveBeenCalledOnce()
  })
  it('revalidates stale selections and never overwrites a newer admin save with an older fetch', async () => {
    setRecaptchaSettings(fixture())
    let finish!: (value: Response) => void
    vi.stubGlobal(
      'fetch',
      vi.fn(
        () =>
          new Promise<Response>((resolve) => {
            finish = resolve
          }),
      ),
    )
    const pending = loadRecaptchaSettings(true)
    const latest = fixture()
    latest.revision = {
      ...latest.revision,
      revisionNo: 3,
      enabled: { ...latest.revision.enabled, problem_list: true },
    }
    setRecaptchaSettings(latest)
    finish(new Response(JSON.stringify({ data: fixture() })))
    expect((await pending).revision.revisionNo).toBe(3)
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(JSON.stringify({ data: latest })),
    )
    expect(await resolveRecaptchaPolicy('/problems', 'get')).toBe('search')
  })
})
