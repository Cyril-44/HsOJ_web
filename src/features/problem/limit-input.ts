export const MIN_TIME_LIMIT_MS = 100
export const MAX_TIME_LIMIT_MS = 4_611_686_018_427
export const MIN_MEMORY_LIMIT_KB = 1024
export const MAX_MEMORY_LIMIT_KB = 8_388_608

/**
 * 解析时间限制输入，支持纯毫秒整数或 `ms` / `msec` / `s` / `sec` / `m` / `min` 后缀。
 * 留空返回 `undefined`，非法或越界返回 `null`。
 */
export function parseTimeLimitInput(raw: string): number | undefined | null {
  const text = raw.trim()
  if (text === '') return undefined
  const match = /^(\d+(?:\.\d+)?)\s*(ms|msec|s|sec|m|min)?$/i.exec(text)
  if (!match) return null
  const numPart = match[1]!
  const rawUnit = match[2]
  if (rawUnit === 'M') return null
  const unit = rawUnit?.toLowerCase()
  const num = Number(numPart)
  if (!Number.isFinite(num)) return null
  let ms: number
  if (!unit || unit === 'ms' || unit === 'msec') {
    if (numPart.includes('.') || !Number.isInteger(num)) return null
    ms = num
  } else if (unit === 's' || unit === 'sec') {
    ms = Math.round(num * 1000)
  } else {
    ms = Math.round(num * 60_000)
  }
  if (
    !Number.isSafeInteger(ms) ||
    ms < MIN_TIME_LIMIT_MS ||
    ms > MAX_TIME_LIMIT_MS
  )
    return null
  return ms
}

/**
 * 解析内存限制输入，支持纯 KB 整数或 `k` / `kb` / `kib` / `m` / `mb` / `mib` / `g` / `gb` / `gib` 后缀。
 * 留空返回 `undefined`，非法或越界返回 `null`。
 */
export function parseMemoryLimitInput(raw: string): number | undefined | null {
  const text = raw.trim()
  if (text === '') return undefined
  const match = /^(\d+(?:\.\d+)?)\s*(k|kb|kib|m|mb|mib|g|gb|gib)?$/i.exec(text)
  if (!match) return null
  const numPart = match[1]!
  const unit = match[2]?.toLowerCase()
  const num = Number(numPart)
  if (!Number.isFinite(num)) return null
  let kb: number
  if (!unit) {
    if (numPart.includes('.') || !Number.isInteger(num)) return null
    kb = num
  } else if (unit === 'k' || unit === 'kb' || unit === 'kib') {
    kb = Math.round(num)
  } else if (unit === 'm' || unit === 'mb' || unit === 'mib') {
    kb = Math.round(num * 1024)
  } else {
    kb = Math.round(num * 1024 * 1024)
  }
  if (!Number.isInteger(kb) || kb < MIN_MEMORY_LIMIT_KB || kb > MAX_MEMORY_LIMIT_KB)
    return null
  return kb
}

export function parseLimitInput(
  text: string,
  kind: 'time' | 'memory',
): number | undefined | null {
  return kind === 'time'
    ? parseTimeLimitInput(text)
    : parseMemoryLimitInput(text)
}
