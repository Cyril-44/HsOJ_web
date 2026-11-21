import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const execute = vi.fn()
vi.mock('../domain/useRecaptcha', () => ({
  ensureRecaptchaV3Token: (...args: unknown[]) => execute(...args),
}))

beforeEach(() => {
  vi.resetModules()
  execute.mockReset().mockResolvedValue('one-use-google-token')
  vi.stubGlobal('localStorage', { getItem: () => 'account-access-token' })
  vi.stubGlobal(
    'fetch',
    vi.fn().mockImplementation(
      async () =>
        new Response(
          JSON.stringify({
            data: { proof: 'server-read-proof', expiresIn: 60 },
          }),
        ),
    ),
  )
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

it('normalizes a trailing slash in the API prefix for read proof exchange', async () => {
  vi.stubEnv('VITE_API_BASE_URL', '/api/')
  const { recaptchaHeaders } = await import('./recaptcha')
  await recaptchaHeaders('search')
  expect(fetch).toHaveBeenCalledWith(
    '/api/auth/recaptcha/search',
    expect.any(Object),
  )
})

describe('read verification fan-out', () => {
  it('shares one exchange across 30 parallel reads and subsequent reads, with no idle executions', async () => {
    const { recaptchaHeaders } = await import('./recaptcha')
    expect(execute).not.toHaveBeenCalled()
    const headers = await Promise.all(
      Array.from({ length: 30 }, () => recaptchaHeaders('search')),
    )
    expect(execute).toHaveBeenCalledTimes(1)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(
      headers.every(
        (item) => item['X-Recaptcha-Proof'] === 'server-read-proof',
      ),
    ).toBe(true)
    await recaptchaHeaders('search')
    expect(execute).toHaveBeenCalledTimes(1)
    await recaptchaHeaders('search', true)
    expect(execute).toHaveBeenCalledTimes(2)
  })
  it('gives every mutation and download a separate Google token and retries failed exchanges', async () => {
    const { recaptchaHeaders } = await import('./recaptcha')
    await Promise.all([
      recaptchaHeaders('submission'),
      recaptchaHeaders('submission'),
      recaptchaHeaders('file_download'),
    ])
    expect(execute).toHaveBeenCalledTimes(3)
    expect(fetch).not.toHaveBeenCalled()
    vi.mocked(fetch).mockRejectedValueOnce(new Error('network'))
    await expect(recaptchaHeaders('read')).rejects.toThrow('network')
    await expect(recaptchaHeaders('read')).resolves.toEqual({
      'X-Recaptcha-Proof': 'server-read-proof',
    })
    expect(fetch).toHaveBeenCalledTimes(2)
  })
})

it('handles a proxy HTML response during proof exchange and allows a later retry', async () => {
  const { recaptchaHeaders } = await import('./recaptcha')
  vi.mocked(fetch).mockResolvedValueOnce(
    new Response('<html>Unavailable</html>', { status: 502 }),
  )
  await expect(recaptchaHeaders('search')).rejects.toMatchObject({
    status: 502,
  })
  await expect(recaptchaHeaders('search')).resolves.toEqual({
    'X-Recaptcha-Proof': 'server-read-proof',
  })
})

it('uses a direct V3 token for unauthenticated reads without calling read-proof exchange', async () => {
  vi.stubGlobal('localStorage', { getItem: () => null })
  const { recaptchaHeaders } = await import('./recaptcha')
  await expect(recaptchaHeaders('read')).resolves.toEqual({
    'X-Recaptcha-Token': 'one-use-google-token',
  })
  expect(execute).toHaveBeenCalledWith('read')
  expect(fetch).not.toHaveBeenCalled()
})
