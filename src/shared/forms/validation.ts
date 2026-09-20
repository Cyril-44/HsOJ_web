import { i18n } from '../i18n'

/**
 * UI 层数据审计：前端能核验的请求先在提交前核验（与后端 openapi 约束
 * 一字面对齐），避免一轮网络往返才拿到失败；规则变化时只改这里。
 * 校验器返回已翻译的错误文案，合法时返回 null。
 */

export const PASSWORD_MIN = 12
export const PASSWORD_MAX = 72
export const EMAIL_MAX = 320
export const DISPLAY_NAME_MAX = 128

/** 对象 slug（题目/博客等）：openapi `^[a-z0-9][a-z0-9_-]{1,127}$`。 */
export const SLUG_PATTERN = /^[a-z0-9][a-z0-9_-]{1,127}$/
/** 电子邮箱：本地@域.后缀 的宽松实用格式，长度由 EMAIL_MAX 约束。 */
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
export const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function tr(key: string, params: Record<string, unknown> = {}): string {
  return i18n.global.t(key, params) as string
}

export function validateEmail(value: string): string | null {
  const email = value.trim()
  if (!email) return tr('validation.required')
  if (email.length > EMAIL_MAX)
    return tr('validation.emailTooLong', { max: EMAIL_MAX })
  if (!EMAIL_PATTERN.test(email)) return tr('validation.emailInvalid')
  return null
}

export function validatePassword(value: string): string | null {
  if (!value) return tr('validation.required')
  if (value.length < PASSWORD_MIN)
    return tr('validation.passwordMin', { min: PASSWORD_MIN })
  if (value.length > PASSWORD_MAX)
    return tr('validation.passwordMax', { max: PASSWORD_MAX })
  return null
}

export function validateDisplayName(value: string): string | null {
  const name = value.trim()
  if (!name) return tr('validation.required')
  if (name.length > DISPLAY_NAME_MAX)
    return tr('validation.displayNameMax', { max: DISPLAY_NAME_MAX })
  return null
}

export function validateSlug(value: string): string | null {
  const slug = value.trim()
  if (!slug) return tr('validation.required')
  if (!SLUG_PATTERN.test(slug)) return tr('validation.slugInvalid')
  return null
}

export function validateUUID(value: string): string | null {
  if (!value.trim()) return tr('validation.required')
  if (!UUID_PATTERN.test(value.trim())) return tr('validation.uuidInvalid')
  return null
}

/** 确认密码一致性；不一致时返回文案，否则 null。 */
export function validateConfirmed(
  password: string,
  confirmed: string,
): string | null {
  return password === confirmed ? null : tr('validation.passwordMismatch')
}
