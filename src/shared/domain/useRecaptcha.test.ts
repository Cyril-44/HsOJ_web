import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../i18n', () => ({ i18n: { global: { t: (key: string) => key } } }))

beforeEach(() => {
  vi.resetModules()
  vi.stubEnv('VITE_RECAPTCHA_V2_SITE_KEY', 'v2-test')
  vi.stubEnv('VITE_RECAPTCHA_V3_SITE_KEY', 'v3-test')
  vi.stubGlobal('window', {})
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

function mockScript() {
  const script = { src: '', remove: vi.fn(), onerror: () => {} }
  const appendChild = vi.fn()
  vi.stubGlobal('document', {
    createElement: () => script,
    head: { appendChild },
  })
  return { script, appendChild }
}

describe('shared reCAPTCHA loader and token lifecycle', () => {
  it('loads once, waits for ready, and executes separately for every action', async () => {
    const { appendChild } = mockScript()
    const captcha = await import('./useRecaptcha')
    let ready: () => void = () => {}
    const execute = vi
      .fn()
      .mockResolvedValueOnce('first')
      .mockResolvedValueOnce('second')
    window.grecaptcha = {
      ready: (cb) => {
        ready = cb
      },
      execute,
      render: vi.fn(),
      reset: vi.fn(),
    }
    const first = captcha.ensureRecaptchaV3Token('submission')
    const second = captcha.ensureRecaptchaV3Token('comment_publish')
    await Promise.resolve()
    expect(appendChild).toHaveBeenCalledTimes(1)
    window.__hsojRecaptchaOnload?.()
    expect(execute).not.toHaveBeenCalled()
    ready()
    expect(await Promise.all([first, second])).toEqual(['first', 'second'])
    expect(execute.mock.calls).toEqual([
      ['v3-test', { action: 'submission' }],
      ['v3-test', { action: 'comment_publish' }],
    ])
  })
  it('rejects load failures and allows a fresh script on retry', async () => {
    const { script, appendChild } = mockScript()
    const { loadGrecaptcha } = await import('./useRecaptcha')
    const failed =
      expect(loadGrecaptcha()).rejects.toThrow('captcha.loadFailed')
    script.onerror()
    await failed
    const retried = loadGrecaptcha()
    expect(appendChild).toHaveBeenCalledTimes(2)
    window.grecaptcha = {
      ready: (cb) => cb(),
      execute: vi.fn(),
      render: vi.fn(),
      reset: vi.fn(),
    }
    window.__hsojRecaptchaOnload?.()
    await expect(retried).resolves.toBe(window.grecaptcha)
  })
  it('times out if Google never initializes', async () => {
    vi.useFakeTimers()
    mockScript()
    const { loadGrecaptcha } = await import('./useRecaptcha')
    const result =
      expect(loadGrecaptcha()).rejects.toThrow('captcha.loadFailed')
    await vi.advanceTimersByTimeAsync(15000)
    await result
  })
  it('does not substitute a v2 key for an absent v3 key', async () => {
    vi.stubEnv('VITE_RECAPTCHA_V3_SITE_KEY', '')
    const { appendChild } = mockScript()
    const { ensureRecaptchaV3Token } = await import('./useRecaptcha')
    expect(await ensureRecaptchaV3Token('submission')).toBeNull()
    expect(appendChild).not.toHaveBeenCalled()
  })
  it('uses explicit rendering when only v2 is configured', async () => {
    vi.stubEnv('VITE_RECAPTCHA_V3_SITE_KEY', '')
    const { script } = mockScript()
    const { loadGrecaptcha } = await import('./useRecaptcha')
    const result = loadGrecaptcha()
    expect(script.src).toContain('render=explicit')
    window.grecaptcha = {
      ready: (cb) => cb(),
      execute: vi.fn(),
      render: vi.fn(),
      reset: vi.fn(),
    }
    window.__hsojRecaptchaOnload?.()
    await result
  })
})
