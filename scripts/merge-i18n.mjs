// 一次性恢复脚本：把被误删的动态构造键（permissions.code.* 等）从 /tmp 中
// 幸存的 WIP locale 合并回当前文件。判定"该不该恢复"用与审计测试相同的
// 规则（scripts/i18n-usage.mjs）。跑完删除本脚本。
import { writeFileSync, readFileSync } from 'node:fs'
import { build } from 'esbuild'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { collectI18nUsage } from './i18n-usage.mjs'

const dir = mkdtempSync(join(tmpdir(), 'hsoj-i18n-'))
async function loadLocale(source) {
  const file = join(dir, `locale-${Math.random().toString(36).slice(2)}.mjs`)
  const result = await build({
    stdin: { contents: source, resolveDir: process.cwd(), loader: 'ts' },
    format: 'esm',
    write: false,
    bundle: false,
  })
  writeFileSync(file, result.outputFiles[0].text)
  return (await import(pathToFileURL(file).href)).default
}

function keyIsUsed(key, keepHints, subtreePrefixes) {
  if (keepHints.has(key)) return true
  for (const prefix of subtreePrefixes) {
    if (key.startsWith(prefix)) return true
  }
  return false
}

/** 把 WIP 里仍被引用、但当前缺失的键深合并进 current（原地）。 */
function mergeMissing(current, wip, prefix, isUsed, restored) {
  for (const [key, item] of Object.entries(wip ?? {})) {
    const path = prefix ? `${prefix}.${key}` : key
    if (item && typeof item === 'object') {
      if (!(key in current)) current[key] = {}
      mergeMissing(current[key], item, path, isUsed, restored)
      // 合并后为空的中间对象清掉
      if (Object.keys(current[key]).length === 0) delete current[key]
    } else if (!(key in current) && isUsed(path)) {
      current[key] = item
      restored.push(path)
    }
  }
}

const ident = /^[A-Za-z_$][A-Za-z0-9_$]*$/
function emitString(text) {
  return `'${String(text).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n')}'`
}
function emit(value, indent) {
  const pad = '  '.repeat(indent)
  const lines = ['{']
  for (const [key, item] of Object.entries(value)) {
    const name = ident.test(key) ? key : `'${key}'`
    if (item && typeof item === 'object') {
      lines.push(`${pad}  ${name}: ${emit(item, indent + 1)},`)
    } else {
      lines.push(`${pad}  ${name}: ${emitString(item)},`)
    }
  }
  lines.push(`${pad}}`)
  return lines.join('\n')
}

const { keepHints, subtreePrefixes } = collectI18nUsage()
const isUsed = (key) => keyIsUsed(key, keepHints, subtreePrefixes)

for (const [path, wipFile] of [
  ['src/shared/i18n/locales/zh-CN.ts', '/tmp/hsoj-i18n-recovered/locale-48je2r44ypf.mjs'],
  ['src/shared/i18n/locales/en-US.ts', '/tmp/hsoj-i18n-recovered/locale-802tcgx537e.mjs'],
]) {
  const current = await loadLocale(readFileSync(path, 'utf8'))
  const wip = (await import(wipFile)).default
  const restored = []
  mergeMissing(current, wip, '', isUsed, restored)
  writeFileSync(path, `export default ${emit(current, 0)}\n`)
  console.log(`${path}: restored ${restored.length} keys`)
  for (const key of restored.sort()) console.log(`  + ${key}`)
}
