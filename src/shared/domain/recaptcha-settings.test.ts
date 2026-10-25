import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('./useRecaptcha', () => ({
  isRecaptchaV2Configured: () => true,
  isRecaptchaV3Configured: () => true,
}))
import {
  loadRecaptchaSettings,
  recaptchaSettings,
  resolveRecaptchaPolicy,
  setRecaptchaSettings,
  type RecaptchaSettings,
} from './recaptcha-settings'
const fixture = (): RecaptchaSettings => ({
  deploymentEnabled: true,
  groups: ['search', 'judge'],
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
      id: 'problem_list',
      group: 'search',
      action: 'search',
      version: 3,
      methods: ['GET'],
      pattern: '^/problems$',
      defaultEnabled: true,
    },
    {
      id: 'submission',
      group: 'judge',
      action: 'submission',
      version: 3,
      methods: ['POST'],
      pattern: '^/submissions$',
      defaultEnabled: true,
    },
    {
      id: 'login',
      group: 'account',
      action: 'auth',
      version: 2,
      methods: ['POST'],
      pattern: '^/auth/login$',
      defaultEnabled: true,
    },
  ],
})
beforeEach(() => {
  recaptchaSettings.value = undefined
  vi.unstubAllGlobals()
})
describe('server-owned verification policy', () => {
  it('loads once for concurrent transports, skips disabled operations and preserves V2', async () => {
    const fetcher = vi
      .fn()
      .mockImplementation(
        async () => new Response(JSON.stringify({ data: fixture() })),
      )
    vi.stubGlobal('fetch', fetcher)
    expect(
      await Promise.all([
        resolveRecaptchaPolicy('/problems?page=2', 'GET', 'search'),
        resolveRecaptchaPolicy('/submissions', 'post', 'submission'),
      ]),
    ).toEqual([null, 'submission'])
    expect(fetcher).toHaveBeenCalledOnce()
    expect(await resolveRecaptchaPolicy('/auth/login', 'POST', null)).toBeNull()
    expect(await resolveRecaptchaPolicy('/unknown', 'POST', 'admin')).toBe(
      'admin',
    )
  })
  it('fails closed on bootstrap failure and permits a subsequent retry', async () => {
    const fetcher = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: fixture() })))
    vi.stubGlobal('fetch', fetcher)
    await expect(
      resolveRecaptchaPolicy('/submissions', 'post', 'submission'),
    ).rejects.toThrow('offline')
    expect(
      await resolveRecaptchaPolicy('/submissions', 'post', 'submission'),
    ).toBe('submission')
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
          resolveRecaptchaPolicy('/problems', 'GET', 'search'),
        ),
      ),
    ).toEqual(Array(20).fill(null))
    expect(fetcher).toHaveBeenCalledOnce()
    await expect(
      resolveRecaptchaPolicy('/problems', 'GET', 'search'),
    ).resolves.toBeNull()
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
    expect(await resolveRecaptchaPolicy('/problems', 'get', 'search')).toBe(
      'search',
    )
  })
})
