// i18n 键引用扫描：静态 t('key') 调用、模板字面量前缀（整棵子树视为已用）、
// 以及点分字面量（labelKey: 'nav.problems' 等经变量传入 t() 的键）。
// 被 reference-audit.test.ts 与一次性清理脚本共同使用，保证两侧规则一致。
//
// 两档语义：
//   used        —— 严格档：一定是 t() 直接引用，缺失即报错；
//   keepHints   —— 宽松档：used + 源码中的点分字面量（恰好等于词条时才生效），
//                  只用于“死键”判定，不作为存在性要求。
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
export const srcRoot = join(__dirname, '../src')

function collectSourceFiles(dir) {
  const result = []
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    const stats = statSync(full)
    if (stats.isDirectory()) {
      if (name === 'locales' || name === 'node_modules') continue
      result.push(...collectSourceFiles(full))
    } else if (/\.(vue|ts)$/.test(name) && !name.endsWith('.test.ts')) {
      result.push(full)
    }
  }
  return result
}

/** 返回 { used, keepHints, subtreePrefixes }（见文件头注释）。 */
export function collectI18nUsage() {
  const used = new Set()
  const keepHints = new Set()
  const subtreePrefixes = new Set()
  const callPattern = /\bt\(\s*['"]([a-zA-Z0-9_.]+)['"]\s*[,)]/g
  // 模板字面量 `prefix.${...}`（无论是否直接在 t() 内：key 也可能由
  // role-catalog 之类的构建函数生成后再传入 t()）→ 整棵子树视为已用。
  const templatePattern = /`([a-zA-Z0-9_.]+)\.\$\{/g
  const dottedPattern = /['"]([a-zA-Z][a-zA-Z0-9]*(?:\.[a-zA-Z0-9_]+)+)['"]/g
  for (const file of collectSourceFiles(srcRoot)) {
    const source = readFileSync(file, 'utf8')
    for (const match of source.matchAll(callPattern)) {
      used.add(match[1] ?? '')
      keepHints.add(match[1] ?? '')
    }
    for (const match of source.matchAll(templatePattern)) {
      subtreePrefixes.add(match[1] + '.')
    }
    for (const match of source.matchAll(dottedPattern)) {
      keepHints.add(match[1] ?? '')
    }
  }
  used.delete('')
  keepHints.delete('')
  return { used, keepHints, subtreePrefixes }
}

/** 扁平化 locale 键：{ a: { b: 'x' } } → {'a.b'}。 */
export function flattenLocaleKeys(value, prefix = '') {
  const keys = new Set()
  for (const [key, item] of Object.entries(value ?? {})) {
    const path = prefix ? `${prefix}.${key}` : key
    if (item && typeof item === 'object') {
      for (const child of flattenLocaleKeys(item, path)) keys.add(child)
    } else {
      keys.add(path)
    }
  }
  return keys
}
