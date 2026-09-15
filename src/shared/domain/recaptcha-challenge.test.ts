import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../i18n', () => ({ i18n: { global: { t: (key: string) => key } } }))
vi.mock('./useRecaptcha', () => ({ isRecaptchaV2Configured: () => true }))
beforeEach(() => vi.resetModules())

describe('v2 challenge queue', () => {
  it('requires a separate checkbox response for concurrent requests', async () => {
    const captcha = await import('./recaptcha-challenge')
    const first = captcha.requestRecaptchaV2Token()
    const second = captcha.requestRecaptchaV2Token()
    await vi.waitFor(() => expect(captcha.recaptchaChallenge.value).not.toBeNull())
    captcha.finishRecaptchaChallenge('first-token')
    expect(await first).toBe('first-token')
    await vi.waitFor(() => expect(captcha.recaptchaChallenge.value).not.toBeNull())
    captcha.finishRecaptchaChallenge('second-token')
    expect(await second).toBe('second-token')
  })
  it('cancels active and queued requests on navigation', async () => {
    const captcha = await import('./recaptcha-challenge')
    const requests = Promise.allSettled([
      captcha.requestRecaptchaV2Token(), captcha.requestRecaptchaV2Token(),
    ])
    await vi.waitFor(() => expect(captcha.recaptchaChallenge.value).not.toBeNull())
    captcha.cancelRecaptchaChallenges()
    expect((await requests).map(result => result.status)).toEqual(['rejected', 'rejected'])
    expect(captcha.recaptchaChallenge.value).toBeNull()
  })
})
