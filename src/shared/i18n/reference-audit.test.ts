import { describe, expect, it } from 'vitest'
import zhCN from './locales/zh-CN'
import enUS from './locales/en-US'
import { collectI18nUsage, flattenLocaleKeys } from '../../../scripts/i18n-usage.mjs'

describe('i18n 引用完整性', () => {
  const zhKeys = flattenLocaleKeys(zhCN)
  const enKeys = flattenLocaleKeys(enUS)
  const { used, keepHints, subtreePrefixes } = collectI18nUsage()

  const keyIsUsed = (key: string) => {
    if (keepHints.has(key)) return true
    for (const prefix of subtreePrefixes) {
      if (key.startsWith(prefix)) return true
    }
    return false
  }

  it('zh 与 en 键位完全对齐', () => {
    const onlyZh = [...zhKeys].filter((key) => !enKeys.has(key))
    const onlyEn = [...enKeys].filter((key) => !zhKeys.has(key))
    expect({ onlyZh, onlyEn }).toEqual({ onlyZh: [], onlyEn: [] })
  })

  it('所有静态 t() 引用在 zh 与 en 中都有词条', () => {
    expect(used.size).toBeGreaterThan(200)
    const missingZh = [...used].filter((key) => !zhKeys.has(key)).sort()
    const missingEn = [...used].filter((key) => !enKeys.has(key)).sort()
    expect({ missingZh, missingEn }).toEqual({ missingZh: [], missingEn: [] })
  })

  it('没有未被引用的词条（防止死键回流）', () => {
    const unusedZh = [...zhKeys].filter((key) => !keyIsUsed(key)).sort()
    const unusedEn = [...enKeys].filter((key) => !keyIsUsed(key)).sort()
    expect({ unusedZh, unusedEn }).toEqual({ unusedZh: [], unusedEn: [] })
  })
})
