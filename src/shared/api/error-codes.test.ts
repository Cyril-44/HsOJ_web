import { describe, expect, it } from 'vitest'
import zhCN from '../i18n/locales/zh-CN'
import enUS from '../i18n/locales/en-US'
import { API_ERROR_KEYS, apiErrorMessageKey } from './error-codes'

/** 扁平化 locale 键（与 reference-audit 同构）。 */
function flatten(value: unknown, prefix = ''): Set<string> {
  const keys = new Set<string>()
  for (const [key, item] of Object.entries(value ?? {})) {
    const path = prefix ? `${prefix}.${key}` : key
    if (item && typeof item === 'object') {
      for (const child of flatten(item, path)) keys.add(child)
    } else keys.add(path)
  }
  return keys
}

describe('apiErrorMessageKey', () => {
  it('已收录错误码映射到 i18n 键，未知码回退 null', () => {
    expect(apiErrorMessageKey('slug_exists')).toBe('apiError.slug_exists')
    expect(apiErrorMessageKey(undefined)).toBeNull()
    expect(apiErrorMessageKey('some_future_code')).toBeNull()
  })
})

describe('错误码目录完整性', () => {
  it('目录里每个错误码在 zh 与 en 都有词条（键值即词条路径）', () => {
    const zhKeys = flatten(zhCN)
    const enKeys = flatten(enUS)
    const missingZh = Object.values(API_ERROR_KEYS).filter(
      (key) => !zhKeys.has(key),
    )
    const missingEn = Object.values(API_ERROR_KEYS).filter(
      (key) => !enKeys.has(key),
    )
    expect({ missingZh, missingEn }).toEqual({ missingZh: [], missingEn: [] })
  })
})
