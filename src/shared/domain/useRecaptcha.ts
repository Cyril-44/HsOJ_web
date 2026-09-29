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

/**
 * v3 token 预热池：编辑器等页面连发多笔写请求，每笔都要一次性 token；
 * 现场 execute 在慢网下要数秒甚至超时。后台保温若干新鲜 token，
 * ensureRecaptchaV3Token 先取池（瞬时），池空再现场执行。
 * token 两分钟过期，池内超过 100 秒即丢弃。
 */
type PooledToken = { token: string; at: number }
const POOL_SIZE = 2
const POOL_STALE_MS = 100_000
const tokenPool = new Map<string, PooledToken[]>()
const warmers = new Map<string, () => void>()

function takePooled(action: string): string | null {
  const pool = tokenPool.get(action)
  if (!pool?.length) return null
  const now = Date.now()
  while (pool.length) {
    const entry = pool.shift()!
    if (now - entry.at < POOL_STALE_MS) return entry.token
  }
  return null
}

/** 现场执行一次 execute（供池补位）。 */
async function executeV3(action: string): Promise<string | null> {
  const api = await loadGrecaptcha()
  return executeWithApi(api, action)
}

async function topUpPool(action: string) {
  if (!isRecaptchaV3Configured()) return // 未配置：不要加载脚本，池保持空
  const pool = tokenPool.get(action) ?? []
  tokenPool.set(action, pool)
  let fresh = 0
  const now = Date.now()
  for (const entry of pool) if (now - entry.at < POOL_STALE_MS) fresh++
  while (fresh < POOL_SIZE) {
    try {
      const token = await executeV3(action)
      if (token) {
        pool.push({ token, at: Date.now() })
        fresh++
      } else break
    } catch {
      break // 网络失败静默：下次 tick 再补
    }
  }
}

/** 后台保温某 action 的 token 池（编辑页挂载时调用；返回停止函数）。 */
export function warmV3Tokens(action: string): () => void {
  if (!isRecaptchaV3Configured()) return () => undefined
  if (warmers.has(action)) return warmers.get(action)!
  void topUpPool(action)
  const timer = window.setInterval(() => void topUpPool(action), 30_000)
  const stop = () => {
    window.clearInterval(timer)
    warmers.delete(action)
  }
  warmers.set(action, stop)
  return stop
}

/** Tokens are single-use and bound to an action: pool first, then live execute. */
export async function ensureRecaptchaV3Token(
  action: string,
): Promise<string | null> {
  if (!isRecaptchaV3Configured()) return null
  const pooled = takePooled(action)
  if (pooled) {
    void topUpPool(action) // 消耗后异步补位
    return pooled
  }
  const api = await loadGrecaptcha()
  return executeWithApi(api, action)
}

async function executeWithApi(
  api: GrecaptchaApi,
  action: string,
): Promise<string | null> {
  return new Promise<string>((resolve, reject) => {
    // execute 走外网且在跨境网络下可能超过 8 秒（实测用户环境如此）：
    // 恢复 15 秒上下限；等待期由预热池吸收（保存时先取池，瞬时）。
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
