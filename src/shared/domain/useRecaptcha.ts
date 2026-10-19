import { i18n } from '../i18n'

export type GrecaptchaApi = {
  ready: (callback: () => void) => void
  execute: (siteKey: string, options: { action: string }) => Promise<string>
  render: (
    el: HTMLElement,
    options: {
      sitekey: string
      callback: (token: string) => void
      'expired-callback': () => void
      'error-callback': () => void
      theme?: 'light' | 'dark'
    },
  ) => number
  reset: (id?: number) => void
}

declare global {
  interface Window {
    grecaptcha?: GrecaptchaApi
    __hsojRecaptchaOnload?: () => void
  }
}

const v3SiteKey = import.meta.env.VITE_RECAPTCHA_V3_SITE_KEY?.trim() || ''
const v2SiteKey = import.meta.env.VITE_RECAPTCHA_V2_SITE_KEY?.trim() || ''
export const isRecaptchaV3Configured = () => Boolean(v3SiteKey)
export const isRecaptchaV2Configured = () => Boolean(v2SiteKey)
export const recaptchaV2SiteKey = () => v2SiteKey

let scriptLoad: Promise<GrecaptchaApi> | undefined

/** One loader for both versions and all widgets; resolve only when Google is ready. */
export function loadGrecaptcha(): Promise<GrecaptchaApi> {
  if (scriptLoad) return scriptLoad
  scriptLoad = new Promise<GrecaptchaApi>((resolve, reject) => {
    const script = document.createElement('script')
    const fail = () => {
      clearTimeout(timer)
      script.remove()
      scriptLoad = undefined
      reject(new Error(i18n.global.t('captcha.loadFailed')))
    }
    const timer = setTimeout(fail, 15000)
    window.__hsojRecaptchaOnload = () => {
      const api = window.grecaptcha
      if (!api?.render || !api.ready) return fail()
      api.ready(() => {
        clearTimeout(timer)
        resolve(api)
      })
    }
    script.src = `https://www.recaptcha.net/recaptcha/api.js?onload=__hsojRecaptchaOnload&render=${encodeURIComponent(v3SiteKey || 'explicit')}`
    script.async = true
    script.defer = true
    script.onerror = fail
    document.head.appendChild(script)
  })
  return scriptLoad
}

// Execute only for a real request. Serialize calls so page fan-out cannot
// flood Google's execute endpoint; each mutation still gets its own token.
let executionQueue: Promise<unknown> = Promise.resolve()
export async function ensureRecaptchaV3Token(
  action: string,
): Promise<string | null> {
  if (!isRecaptchaV3Configured()) return null
  const execute = executionQueue.then(async () =>
    executeWithApi(await loadGrecaptcha(), action),
  )
  executionQueue = execute.catch(() => undefined)
  return execute
}

async function executeWithApi(
  api: GrecaptchaApi,
  action: string,
): Promise<string | null> {
  return new Promise<string>((resolve, reject) => {
    // Bound network waits; a failed execution does not block later requests.
    const timer = setTimeout(
      () => reject(new Error(i18n.global.t('captcha.loadFailed'))),
      15000,
    )
    Promise.resolve()
      .then(() => api.execute(v3SiteKey, { action }))
      .then((token) => {
        if (!token) throw new Error(i18n.global.t('captcha.loadFailed'))
        resolve(token)
      })
      .catch(() => reject(new Error(i18n.global.t('captcha.loadFailed'))))
      .finally(() => clearTimeout(timer))
  })
}
