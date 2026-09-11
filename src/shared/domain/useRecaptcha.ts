/**
 * reCAPTCHA 集成。
 *
 * - v3（隐式/无感）：代码提交、发帖、发博客等写操作前调用
 *   `ensureRecaptchaV3Token(action)` 刷新 token；`src/shared/api/http.ts`
 *   会自动把 sessionStorage 中的 `oj.recaptchaToken` 附到写请求头
 *   `X-Recaptcha-Token`，与 openapi.yaml 的 x-hsoj-recaptcha 策略对齐。
 * - v2（Checkbox）：登录/注册/后台敏感操作使用 `<RecaptchaV2>` 组件，
 *   由用户显式勾选后取 token 随表单提交。
 */

const TOKEN_KEY = 'oj.recaptchaToken'
const TOKEN_AT_KEY = 'oj.recaptchaTokenAt'
/** reCAPTCHA token 有效期约 2 分钟，提前 30 秒视为过期。 */
const TOKEN_TTL_MS = 90_000

/** google reCAPTCHA 脚本注入的完整 API（v3 execute + v2 显式 render/reset）。 */
export type GrecaptchaApi = {
  ready: (callback: () => void) => void
  execute: (siteKey: string, options: { action: string }) => Promise<string>
  render: (
    el: HTMLElement,
    options: {
      sitekey: string
      callback: (token: string) => void
      'expired-callback': () => void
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

export function isRecaptchaV3Configured(): boolean {
  return v3SiteKey.length > 0
}

export function isRecaptchaV2Configured(): boolean {
  return v2SiteKey.length > 0
}

export function recaptchaV2SiteKey(): string {
  return v2SiteKey
}

const scriptLoads = new Map<string, Promise<void>>()

function loadScript(src: string): Promise<void> {
  const existing = scriptLoads.get(src)
  if (existing) return existing
  const promise = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = src
    script.async = true
    script.defer = true
    script.onload = () => resolve()
    script.onerror = () => reject(new Error(`无法加载 reCAPTCHA 脚本：${src}`))
    document.head.appendChild(script)
  })
  scriptLoads.set(src, promise)
  return promise
}

async function loadGrecaptcha(): Promise<GrecaptchaApi> {
  await loadScript(`https://www.google.com/recaptcha/api.js?render=${v3SiteKey}`)
  if (!window.grecaptcha) throw new Error('reCAPTCHA v3 未初始化')
  return window.grecaptcha
}

function cachedToken(): string | null {
  const token = sessionStorage.getItem(TOKEN_KEY)
  const at = Number(sessionStorage.getItem(TOKEN_AT_KEY) ?? 0)
  if (!token || !Number.isFinite(at)) return null
  if (Date.now() - at > TOKEN_TTL_MS) return null
  return token
}

/**
 * 确保 sessionStorage 里有一个新鲜的 v3 token（写操作前调用）。
 * 未配置站点密钥（本地开发）时返回 null，由服务端策略决定是否放行。
 */
export async function ensureRecaptchaV3Token(
  action: string,
): Promise<string | null> {
  const cached = cachedToken()
  if (cached) return cached
  if (!isRecaptchaV3Configured()) return null
  try {
    const grecaptcha = await loadGrecaptcha()
    const token = await grecaptcha.execute(v3SiteKey, { action })
    sessionStorage.setItem(TOKEN_KEY, token)
    sessionStorage.setItem(TOKEN_AT_KEY, String(Date.now()))
    return token
  } catch {
    // 人机验证失败不阻断业务请求：请求仍会发出，由服务端按策略裁决。
    return null
  }
}
