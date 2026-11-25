import {
  compareRelativePaths,
  splitTestdataPath,
  type TreeFile,
} from './file-tree'
import { compareFileManagerNames } from '../file-manager/file-manager'
import type { ImportedCase, ImportedGroup } from './problem-package'

type YamlPrimitive = string | number | boolean | null
type YamlValue = YamlPrimitive | YamlObject | YamlValue[]
type YamlObject = { [key: string]: YamlValue }

type YamlLine = {
  lineNo: number
  indent: number
  text: string
}

export type LuoguParseOutcome = {
  format: 'luogu' | 'hydro'
  groups: ImportedGroup[]
  timeLimitMs?: number
  memoryLimitKb?: number
  warnings: string[]
  recognized: boolean
}

function stripInlineComment(raw: string): string {
  let quote: '"' | "'" | null = null
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i]!
    if (quote === '"') {
      if (ch === '\\') {
        i++
        continue
      }
      if (ch === '"') quote = null
    } else if (quote === "'") {
      if (ch === "'" && raw[i + 1] === "'") {
        i++
        continue
      }
      if (ch === "'") quote = null
    } else {
      if (ch === '"' || ch === "'") quote = ch
      else if (ch === '#' && (i === 0 || /\s/.test(raw[i - 1]!))) {
        return raw.slice(0, i).trimEnd()
      }
    }
  }
  return raw.trimEnd()
}

function unquoteScalar(raw: string): string {
  if (raw.startsWith('"') && raw.endsWith('"') && raw.length >= 2) {
    return raw
      .slice(1, -1)
      .replace(/\\"/g, '"')
      .replace(/\\\\/g, '\\')
      .replace(/\\t/g, '\t')
      .replace(/\\n/g, '\n')
  }
  if (raw.startsWith("'") && raw.endsWith("'") && raw.length >= 2) {
    return raw.slice(1, -1).replace(/''/g, "'")
  }
  return raw
}

function splitTopLevelItems(inner: string): string[] {
  const items: string[] = []
  let current = ''
  let quote: '"' | "'" | null = null
  let depth = 0
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i]!
    if (quote === '"') {
      current += ch
      if (ch === '\\' && i + 1 < inner.length) {
        current += inner[++i]!
      } else if (ch === '"') {
        quote = null
      }
    } else if (quote === "'") {
      current += ch
      if (ch === "'" && inner[i + 1] === "'") {
        current += "'"
        i++
      } else if (ch === "'") {
        quote = null
      }
    } else {
      if (ch === '"' || ch === "'") {
        quote = ch
        current += ch
      } else if (ch === '[') {
        depth++
        current += ch
      } else if (ch === ']') {
        depth = Math.max(0, depth - 1)
        current += ch
      } else if (ch === ',' && depth === 0) {
        if (current.trim()) items.push(current.trim())
        current = ''
      } else {
        current += ch
      }
    }
  }
  if (current.trim()) items.push(current.trim())
  return items
}

function parseScalar(raw: string): YamlValue {
  const trimmed = raw.trim()
  if (trimmed === '' || trimmed === 'null' || trimmed === '~') return null
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2)
  ) {
    return unquoteScalar(trimmed)
  }
  if (trimmed === 'true' || trimmed === 'True' || trimmed === 'TRUE')
    return true
  if (trimmed === 'false' || trimmed === 'False' || trimmed === 'FALSE')
    return false
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
    const inner = trimmed.slice(1, -1).trim()
    if (!inner) return []
    return splitTopLevelItems(inner).map((item) => parseScalar(item))
  }
  if (/^-?\d+(?:\.\d+)?$/.test(trimmed)) {
    const num = Number(trimmed)
    if (Number.isFinite(num)) return num
  }
  return trimmed
}

function findMappingColon(text: string): number {
  let quote: '"' | "'" | null = null
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!
    if (quote === '"') {
      if (ch === '\\') {
        i++
        continue
      }
      if (ch === '"') quote = null
    } else if (quote === "'") {
      if (ch === "'" && text[i + 1] === "'") {
        i++
        continue
      }
      if (ch === "'") quote = null
    } else {
      if (ch === '"' || ch === "'") quote = ch
      else if (ch === ':') {
        const next = text[i + 1]
        if (next === undefined || next === ' ' || next === '\t') return i
      }
    }
  }
  return -1
}

function preprocessYaml(raw: string): { lines?: YamlLine[]; error?: string } {
  const normalized = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  const rawLines = normalized.split('\n')
  const lines: YamlLine[] = []
  for (let idx = 0; idx < rawLines.length; idx++) {
    const rawLine = rawLines[idx]!
    if (/^\s*$/.test(rawLine)) continue
    const leadingMatch = /^([ \t]*)/.exec(rawLine)
    const leading = leadingMatch?.[1] ?? ''
    if (leading.includes('\t')) {
      return {
        error: `第 ${idx + 1} 行包含制表符（Tab）缩进，请改用空格缩进`,
      }
    }
    const stripped = stripInlineComment(rawLine.slice(leading.length))
    if (!stripped.trim()) continue
    lines.push({
      lineNo: idx + 1,
      indent: leading.length,
      text: stripped.trimStart(),
    })
  }
  return { lines }
}

function parseYamlBlock(
  lines: YamlLine[],
  startIndex: number,
  expectedIndent: number,
): { value: YamlValue; nextIndex: number } {
  const first = lines[startIndex]
  if (!first) return { value: {}, nextIndex: startIndex }
  if (first.text === '-' || first.text.startsWith('- ')) {
    return parseYamlSequence(lines, startIndex, expectedIndent)
  }
  return parseYamlMapping(lines, startIndex, expectedIndent)
}

function parseYamlSequence(
  lines: YamlLine[],
  startIndex: number,
  seqIndent: number,
): { value: YamlValue[]; nextIndex: number } {
  const items: YamlValue[] = []
  let i = startIndex
  while (i < lines.length) {
    const line = lines[i]!
    if (line.indent < seqIndent) break
    if (line.indent > seqIndent) {
      throw new Error(`第 ${line.lineNo} 行缩进异常`)
    }
    if (line.text !== '-' && !line.text.startsWith('- ')) break
    const afterDash = line.text.slice(1).trimStart()
    i++
    if (!afterDash) {
      if (i < lines.length && lines[i]!.indent > seqIndent) {
        const nested = parseYamlBlock(lines, i, lines[i]!.indent)
        items.push(nested.value)
        i = nested.nextIndex
      } else {
        items.push(null)
      }
      continue
    }
    const colon = findMappingColon(afterDash)
    if (colon >= 0) {
      const key = unquoteScalar(afterDash.slice(0, colon).trim())
      const rest = afterDash.slice(colon + 1).trimStart()
      const obj: YamlObject = {}
      const inlineOffset = line.text.length - afterDash.length
      const itemIndent = seqIndent + inlineOffset
      if (rest) {
        obj[key] = parseScalar(rest)
      } else if (i < lines.length && lines[i]!.indent > itemIndent) {
        const nested = parseYamlBlock(lines, i, lines[i]!.indent)
        obj[key] = nested.value
        i = nested.nextIndex
      } else {
        obj[key] = null
      }
      if (i < lines.length && lines[i]!.indent === itemIndent) {
        const extra = parseYamlMapping(lines, i, itemIndent)
        Object.assign(obj, extra.value)
        i = extra.nextIndex
      } else if (i < lines.length && lines[i]!.indent > itemIndent) {
        throw new Error(`第 ${lines[i]!.lineNo} 行缩进异常`)
      }
      items.push(obj)
      continue
    }
    items.push(parseScalar(afterDash))
  }
  return { value: items, nextIndex: i }
}

function parseYamlMapping(
  lines: YamlLine[],
  startIndex: number,
  mapIndent: number,
): { value: YamlObject; nextIndex: number } {
  const obj: YamlObject = {}
  let i = startIndex
  while (i < lines.length) {
    const line = lines[i]!
    if (line.indent < mapIndent) break
    if (line.indent > mapIndent) {
      throw new Error(`第 ${line.lineNo} 行缩进异常`)
    }
    if (line.text === '-' || line.text.startsWith('- ')) break
    const colon = findMappingColon(line.text)
    if (colon < 0) {
      throw new Error(`第 ${line.lineNo} 行缺少键值对分隔符 ":"`)
    }
    const key = unquoteScalar(line.text.slice(0, colon).trim())
    const rest = line.text.slice(colon + 1).trimStart()
    i++
    if (rest) {
      obj[key] = parseScalar(rest)
    } else if (i < lines.length && lines[i]!.indent > mapIndent) {
      const nested = parseYamlBlock(lines, i, lines[i]!.indent)
      obj[key] = nested.value
      i = nested.nextIndex
    } else {
      obj[key] = null
    }
  }
  return { value: obj, nextIndex: i }
}

export function parseSimpleYamlDocument(raw: string): {
  root?: YamlObject
  error?: string
} {
  const prep = preprocessYaml(raw)
  if (prep.error) return { error: prep.error }
  const lines = prep.lines ?? []
  if (lines.length === 0) return { root: {} }
  try {
    const first = lines[0]!
    if (first.text === '-' || first.text.startsWith('- ')) {
      return { error: 'config.yml 顶层应为键值映射（不能以列表开头）' }
    }
    const parsed = parseYamlMapping(lines, 0, first.indent)
    if (parsed.nextIndex < lines.length) {
      return { error: `第 ${lines[parsed.nextIndex]!.lineNo} 行结构无法解析` }
    }
    return { root: parsed.value }
  } catch (error: unknown) {
    return {
      error: error instanceof Error ? error.message : 'YAML 解析失败',
    }
  }
}

function asNonNegativeNumber(val: unknown): number | undefined {
  if (typeof val === 'number' && Number.isFinite(val) && val >= 0) return val
  if (typeof val === 'string' && /^\d+(?:\.\d+)?$/.test(val.trim())) {
    const n = Number(val.trim())
    if (Number.isFinite(n) && n >= 0) return n
  }
  return undefined
}

function parseTimeMs(val: unknown, defaultUnit: 'ms' | 's' = 'ms'): number | undefined {
  if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
    return Math.round(defaultUnit === 's' ? val * 1000 : val)
  }
  if (typeof val !== 'string') return undefined
  const m = /^(\d+(?:\.\d+)?)\s*(ms|s)?$/i.exec(val.trim())
  if (!m) return undefined
  const num = Number(m[1])
  if (!Number.isFinite(num) || num <= 0) return undefined
  const unit = (m[2] ?? defaultUnit).toLowerCase()
  return Math.round(unit === 's' ? num * 1000 : num)
}

function parseMemoryKb(val: unknown, defaultUnit: 'kb' | 'mb' = 'kb'): number | undefined {
  if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
    return Math.round(defaultUnit === 'mb' ? val * 1024 : val)
  }
  if (typeof val !== 'string') return undefined
  const m = /^(\d+(?:\.\d+)?)\s*(gb|g|mb|m|kb|k|b)?$/i.exec(val.trim())
  if (!m) return undefined
  const num = Number(m[1])
  if (!Number.isFinite(num) || num <= 0) return undefined
  const unit = (m[2] ?? defaultUnit).toLowerCase()
  if (unit === 'gb' || unit === 'g') return Math.round(num * 1024 * 1024)
  if (unit === 'mb' || unit === 'm') return Math.round(num * 1024)
  if (unit === 'b') return Math.max(1, Math.round(num / 1024))
  return Math.round(num)
}

function normalizePath(raw: string): string {
  return raw.replace(/\\/g, '/').replace(/^\/+/, '').replace(/^\.\//, '')
}

function joinDir(dir: string, rel: string): string {
  const cleanRel = normalizePath(rel)
  if (!dir) return cleanRel
  if (cleanRel.startsWith(`${dir}/`)) return cleanRel
  return `${dir}/${cleanRel}`
}

type FileIndex = {
  files: TreeFile[]
  byPath: Map<string, TreeFile>
  byBaseName: Map<string, TreeFile[]>
  inByDirStem: Map<string, TreeFile>
  outByDirStem: Map<string, TreeFile>
  ansByDirStem: Map<string, TreeFile>
}

function buildFileIndex(selected: TreeFile[]): FileIndex {
  const byPath = new Map<string, TreeFile>()
  const byBaseName = new Map<string, TreeFile[]>()
  const inByDirStem = new Map<string, TreeFile>()
  const outByDirStem = new Map<string, TreeFile>()
  const ansByDirStem = new Map<string, TreeFile>()

  for (const file of selected) {
    const norm = normalizePath(file.path)
    byPath.set(norm, file)
    const base = norm.replace(/^.*\//, '')
    const list = byBaseName.get(base) ?? []
    list.push(file)
    byBaseName.set(base, list)
    const { dir, stem, role } = splitTestdataPath(norm)
    const key = `${dir}\0${stem}`
    if (role === 'in' && !inByDirStem.has(key)) inByDirStem.set(key, file)
    else if (role === 'out' && !outByDirStem.has(key)) outByDirStem.set(key, file)
    else if (role === 'ans' && !ansByDirStem.has(key)) ansByDirStem.set(key, file)
  }

  return {
    files: selected,
    byPath,
    byBaseName,
    inByDirStem,
    outByDirStem,
    ansByDirStem,
  }
}

function resolveSelectedFile(
  index: FileIndex,
  ref: string,
  configDir: string,
  warnings: string[],
): TreeFile | null {
  const norm = normalizePath(ref)
  const exact = index.byPath.get(norm)
  if (exact) return exact
  if (configDir) {
    const joined = index.byPath.get(joinDir(configDir, norm))
    if (joined) return joined
  }
  if (norm.includes('/')) {
    const suffixMatches = index.files.filter((file) => {
      const candidate = normalizePath(file.path)
      return candidate === norm || candidate.endsWith(`/${norm}`)
    })
    if (suffixMatches.length === 1) return suffixMatches[0]!
    if (suffixMatches.length > 1) {
      warnings.push(
        `config.yml 中的「${ref}」匹配到多个路径，已跳过以避免跨目录错配`,
      )
      return null
    }
  }
  const base = norm.replace(/^.*\//, '')
  const candidates = index.byBaseName.get(base) ?? []
  if (candidates.length === 1) return candidates[0]!
  if (candidates.length > 1) {
    warnings.push(
      `config.yml 中的「${ref}」匹配到多个目录的同名文件，已跳过以避免跨目录错配`,
    )
    return null
  }
  return null
}

function findSameDirAnswer(
  index: FileIndex,
  inputFile: TreeFile,
): TreeFile | null {
  const { dir, stem } = splitTestdataPath(inputFile.path)
  const key = `${dir}\0${stem}`
  return index.outByDirStem.get(key) ?? index.ansByDirStem.get(key) ?? null
}

function findSameDirInput(
  index: FileIndex,
  answerFile: TreeFile,
): TreeFile | null {
  const { dir, stem } = splitTestdataPath(answerFile.path)
  return index.inByDirStem.get(`${dir}\0${stem}`) ?? null
}

type ResolvedPerCaseConfig = {
  input: TreeFile
  answer: TreeFile | null
  subtaskId?: string | number
  score?: number
  timeLimitMs?: number
  memoryLimitKb?: number
  isPretest?: boolean
}

function uniformOrMaxLimit(
  values: Array<number | undefined>,
  label: string,
  unit: string,
  groupName: string,
  warnings: string[],
): number | undefined {
  const defined = values.filter((v): v is number => v !== undefined)
  if (defined.length === 0) return undefined
  const unique = [...new Set(defined)]
  if (unique.length === 1) return unique[0]!
  const chosen = Math.max(...unique)
  warnings.push(
    `${groupName} 内测试点${label}不一致（${unique.join('/')} ${unit}），HsOJ 按组生效，已取最大值 ${chosen} ${unit}`,
  )
  return chosen
}

function parseSubtaskId(val: unknown): string | number | undefined {
  if (typeof val === 'number' && Number.isFinite(val)) return val
  if (typeof val === 'string' && val.trim() !== '') {
    const trimmed = val.trim()
    if (/^-?\d+$/.test(trimmed)) return Number(trimmed)
    return trimmed
  }
  return undefined
}

function appendFidelitySumGroups(
  items: ResolvedPerCaseConfig[],
  nameForBucket: (idx: number, bucketCount: number) => string,
  groups: ImportedGroup[],
  warnings: string[],
  unscoredWarningLabel: (idx: number, name: string) => string,
): number {
  const buckets: Array<{
    scoreKey: string
    timeLimitMs?: number
    memoryLimitKb?: number
    items: ResolvedPerCaseConfig[]
  }> = []
  const signatureOf = (item: ResolvedPerCaseConfig) =>
    `${item.score ?? ''}|${item.timeLimitMs ?? ''}|${item.memoryLimitKb ?? ''}`
  for (const item of items) {
    const sig = signatureOf(item)
    const prev = buckets[buckets.length - 1]
    if (prev && prev.scoreKey === sig) {
      prev.items.push(item)
    } else {
      buckets.push({
        scoreKey: sig,
        timeLimitMs: item.timeLimitMs,
        memoryLimitKb: item.memoryLimitKb,
        items: [item],
      })
    }
  }
  for (const [idx, bucket] of buckets.entries()) {
    const name = nameForBucket(idx, buckets.length)
    const definedScores = bucket.items
      .map((i) => i.score)
      .filter((s): s is number => s !== undefined)
    const totalScore =
      definedScores.length === bucket.items.length && definedScores.length > 0
        ? definedScores.reduce((a, b) => a + b, 0)
        : null
    if (definedScores.length > 0 && definedScores.length < bucket.items.length) {
      warnings.push(unscoredWarningLabel(idx, name))
    }
    groups.push({
      name,
      score: totalScore,
      scoringType: 'sum',
      ...(bucket.timeLimitMs !== undefined
        ? { timeLimitMs: bucket.timeLimitMs }
        : {}),
      ...(bucket.memoryLimitKb !== undefined
        ? { memoryLimitKb: bucket.memoryLimitKb }
        : {}),
      cases: bucket.items.map((item) => ({
        inputId: item.input.id,
        answerId: item.answer?.id ?? null,
      })),
    })
  }
  return buckets.length
}

function compareSubtaskIds(a: string | number, b: string | number): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b
  return compareFileManagerNames(String(a), String(b))
}

function appendUnclaimedCases(
  index: FileIndex,
  claimedInputIds: Set<string>,
  claimedAnswerIds: Set<string>,
  groups: ImportedGroup[],
  warnings: string[],
) {
  const unclaimedInputs = index.files
    .filter((file) => {
      const { role } = splitTestdataPath(file.path)
      return role === 'in' && !claimedInputIds.has(file.id)
    })
    .sort((a, b) => {
      const pa = splitTestdataPath(a.path)
      const pb = splitTestdataPath(b.path)
      const dc = compareRelativePaths(pa.dir, pb.dir)
      return dc !== 0 ? dc : compareFileManagerNames(pa.stem, pb.stem)
    })

  if (unclaimedInputs.length === 0) return

  const extraCases: ImportedCase[] = []
  for (const input of unclaimedInputs) {
    const ans = findSameDirAnswer(index, input)
    const answerId = ans && !claimedAnswerIds.has(ans.id) ? ans.id : null
    if (answerId) claimedAnswerIds.add(answerId)
    extraCases.push({ inputId: input.id, answerId })
  }
  groups.push({
    name: `Subtask ${groups.length + 1}`,
    score: null,
    scoringType: 'sum',
    cases: extraCases,
  })
  warnings.push(
    `有 ${extraCases.length} 个未在 config.yml 中配置的测试点，已收入兜底分组「${groups[groups.length - 1]!.name}」（未设分）`,
  )
}

function buildHydroSubtasksPlan(
  root: YamlObject,
  configDir: string,
  index: FileIndex,
  warnings: string[],
  hasProblemYaml: boolean,
): LuoguParseOutcome {
  const rawSubtasks = root.subtasks
  if (!Array.isArray(rawSubtasks) || rawSubtasks.length === 0) {
    return { format: 'luogu', groups: [], warnings, recognized: false }
  }

  const globalTimeMs = parseTimeMs(root.timeLimit ?? root.time, 's')
  const globalMemoryKb = parseMemoryKb(root.memoryLimit ?? root.memory, 'mb')

  type DraftSubtaskEntry = {
    rawId?: string | number
    group: ImportedGroup
    rawDeps: Array<string | number>
  }
  const built: DraftSubtaskEntry[] = []
  const idToName = new Map<string, string>()
  const claimedInputIds = new Set<string>()
  const claimedAnswerIds = new Set<string>()

  for (let idx = 0; idx < rawSubtasks.length; idx++) {
    const rawSub = rawSubtasks[idx]
    if (!rawSub || typeof rawSub !== 'object' || Array.isArray(rawSub)) {
      warnings.push(`config.yml 的第 ${idx + 1} 个 subtask 格式无效，已跳过`)
      continue
    }
    const sub = rawSub as YamlObject
    const rawId = parseSubtaskId(sub.id)
    const name =
      typeof sub.name === 'string' && sub.name.trim()
        ? sub.name.trim()
        : rawId !== undefined
          ? `Subtask ${rawId}`
          : `Subtask ${idx + 1}`
    if (rawId !== undefined) idToName.set(String(rawId), name)

    const score = asNonNegativeNumber(sub.score) ?? null
    const rawScoring =
      typeof sub.scoringType === 'string'
        ? sub.scoringType.trim().toLowerCase()
        : typeof sub.type === 'string'
          ? sub.type.trim().toLowerCase()
          : 'min'
    let scoringType: 'sum' | 'group_min' = 'group_min'
    if (rawScoring === 'sum') {
      scoringType = 'sum'
    } else if (rawScoring === 'min' || rawScoring === 'group_min') {
      scoringType = 'group_min'
    } else {
      warnings.push(
        `${name} 使用了计分方式「${rawScoring}」，HsOJ 暂不支持，已回退为 group_min（Min）`,
      )
    }

    const timeLimitMs = parseTimeMs(sub.timeLimit ?? sub.time, 's')
    const memoryLimitKb = parseMemoryKb(sub.memoryLimit ?? sub.memory, 'mb')

    const rawDepsSource = sub.if ?? sub.dependencies
    const rawDeps: Array<string | number> = []
    if (Array.isArray(rawDepsSource)) {
      for (const dep of rawDepsSource) {
        if (typeof dep === 'number' || typeof dep === 'string') rawDeps.push(dep)
      }
    } else if (
      typeof rawDepsSource === 'number' ||
      typeof rawDepsSource === 'string'
    ) {
      rawDeps.push(rawDepsSource)
    }

    const rawCases = Array.isArray(sub.cases) ? sub.cases : []
    const cases: ImportedCase[] = []
    for (const rawCase of rawCases) {
      let inputRef = ''
      let outputRef = ''
      if (typeof rawCase === 'string') {
        inputRef = rawCase
      } else if (
        rawCase &&
        typeof rawCase === 'object' &&
        !Array.isArray(rawCase)
      ) {
        const obj = rawCase as YamlObject
        inputRef = typeof obj.input === 'string' ? obj.input : ''
        outputRef = typeof obj.output === 'string' ? obj.output : ''
      }
      if (!inputRef) continue
      const inputFile = resolveSelectedFile(index, inputRef, configDir, warnings)
      if (!inputFile) {
        warnings.push(`${name} 引用的测试点「${inputRef}」未在所选文件中找到`)
        continue
      }
      let answerFile: TreeFile | null = null
      if (outputRef) {
        const explicitOut = resolveSelectedFile(index, outputRef, configDir, warnings)
        if (explicitOut) {
          const inDir = splitTestdataPath(inputFile.path).dir
          const outDir = splitTestdataPath(explicitOut.path).dir
          if (inDir === outDir) {
            answerFile = explicitOut
          } else {
            warnings.push(
              `${name} 中「${inputRef}」与「${outputRef}」位于不同目录，拒绝跨目录配对`,
            )
          }
        } else {
          warnings.push(`${name} 引用的输出文件「${outputRef}」未找到`)
        }
      } else {
        answerFile = findSameDirAnswer(index, inputFile)
      }
      claimedInputIds.add(inputFile.id)
      if (answerFile) claimedAnswerIds.add(answerFile.id)
      cases.push({ inputId: inputFile.id, answerId: answerFile?.id ?? null })
    }

    if (cases.length === 0) {
      warnings.push(`${name} 未匹配到任何测试点，已跳过`)
      continue
    }

    built.push({
      rawId,
      group: {
        name,
        score,
        scoringType,
        ...(timeLimitMs !== undefined ? { timeLimitMs } : {}),
        ...(memoryLimitKb !== undefined ? { memoryLimitKb } : {}),
        cases,
      },
      rawDeps,
    })
  }

  if (built.length === 0) {
    return {
      format: hasProblemYaml ? 'hydro' : 'luogu',
      groups: [],
      timeLimitMs: globalTimeMs,
      memoryLimitKb: globalMemoryKb,
      warnings,
      recognized: true,
    }
  }

  for (const item of built) {
    const depNames: string[] = []
    for (const dep of item.rawDeps) {
      const mapped = idToName.get(String(dep))
      if (mapped && mapped !== item.group.name) {
        if (!depNames.includes(mapped)) depNames.push(mapped)
      } else if (typeof dep === 'string' && built.some((b) => b.group.name === dep)) {
        if (!depNames.includes(dep)) depNames.push(dep)
      } else {
        warnings.push(`${item.group.name} 依赖的子任务「${dep}」未导入，已忽略`)
      }
    }
    if (depNames.length > 0) item.group.dependencyGroupNames = depNames
  }

  const groups = built.map((item) => item.group)
  appendUnclaimedCases(index, claimedInputIds, claimedAnswerIds, groups, warnings)

  return {
    format: hasProblemYaml ? 'hydro' : 'luogu',
    groups,
    timeLimitMs: globalTimeMs,
    memoryLimitKb: globalMemoryKb,
    warnings,
    recognized: true,
  }
}

export function buildLuoguConfigPlan(
  rawYaml: string,
  configPath: string,
  selected: TreeFile[],
  hasProblemYaml = false,
): LuoguParseOutcome {
  const warnings: string[] = []
  const configDir = splitTestdataPath(configPath).dir
  const parsed = parseSimpleYamlDocument(rawYaml)
  if (parsed.error || !parsed.root) {
    warnings.push(
      `config.yml 解析失败（${parsed.error ?? '格式无效'}），按通用配对导入`,
    )
    return { format: 'luogu', groups: [], warnings, recognized: true }
  }

  const root = parsed.root
  const index = buildFileIndex(selected)

  if ('subtasks' in root && Array.isArray(root.subtasks)) {
    return buildHydroSubtasksPlan(root, configDir, index, warnings, hasProblemYaml)
  }

  // Classic Luogu per-case mapping: keys end in .in / .out / .ans
  const globalTimeMs =
    root.timeLimit !== undefined
      ? parseTimeMs(root.timeLimit, 'ms')
      : parseTimeMs(root.time, 's')
  const globalMemoryKb =
    root.memoryLimit !== undefined
      ? parseMemoryKb(root.memoryLimit, 'kb')
      : parseMemoryKb(root.memory, 'mb')

  const entryMap = new Map<string, ResolvedPerCaseConfig>()
  let hasPretest = false
  let foundCaseKeys = 0

  for (const [key, rawVal] of Object.entries(root)) {
    const keyInfo = splitTestdataPath(key)
    if (!keyInfo.role) continue
    foundCaseKeys++

    if (!rawVal || typeof rawVal !== 'object' || Array.isArray(rawVal)) {
      warnings.push(`config.yml 中「${key}」配置不是对象，已忽略`)
      continue
    }
    const cfg = rawVal as YamlObject
    const matched = resolveSelectedFile(index, key, configDir, warnings)
    if (!matched) {
      warnings.push(`config.yml 中配置的「${key}」未在所选文件中找到`)
      continue
    }

    const input = keyInfo.role === 'in' ? matched : findSameDirInput(index, matched)
    if (!input) {
      warnings.push(`config.yml 中「${key}」缺少同目录对应的 .in 输入文件`)
      continue
    }
    const answer =
      keyInfo.role === 'in'
        ? findSameDirAnswer(index, matched)
        : matched

    const subtaskId = parseSubtaskId(cfg.subtaskId ?? cfg.subtask)
    const score = asNonNegativeNumber(cfg.score)
    const timeLimitMs = parseTimeMs(cfg.timeLimit ?? cfg.time, 'ms')
    const memoryLimitKb = parseMemoryKb(cfg.memoryLimit ?? cfg.memory, 'kb')
    const isPretest = cfg.isPretest === true
    if (isPretest) hasPretest = true

    const existing = entryMap.get(input.id)
    if (existing) {
      if (
        (subtaskId !== undefined && existing.subtaskId !== undefined && existing.subtaskId !== subtaskId) ||
        (score !== undefined && existing.score !== undefined && existing.score !== score)
      ) {
        warnings.push(`测试点「${input.path}」同时在输入与输出键下存在冲突配置，以先出现者为准`)
      }
      if (existing.subtaskId === undefined) existing.subtaskId = subtaskId
      if (existing.score === undefined) existing.score = score
      if (existing.timeLimitMs === undefined) existing.timeLimitMs = timeLimitMs
      if (existing.memoryLimitKb === undefined)
        existing.memoryLimitKb = memoryLimitKb
      if (!existing.answer && answer) existing.answer = answer
      continue
    }

    entryMap.set(input.id, {
      input,
      answer,
      subtaskId,
      score,
      timeLimitMs,
      memoryLimitKb,
      isPretest,
    })
  }

  if (foundCaseKeys === 0) {
    warnings.push('config.yml 中未识别到 subtasks 或测试点配置，按通用配对导入')
    return { format: 'luogu', groups: [], warnings, recognized: true }
  }

  if (hasPretest) {
    warnings.push('config.yml 中的 isPretest 标记已忽略（HsOJ 暂不区分 pretest）')
  }

  const resolvedEntries = [...entryMap.values()].sort((a, b) => {
    const pa = splitTestdataPath(a.input.path)
    const pb = splitTestdataPath(b.input.path)
    const dc = compareRelativePaths(pa.dir, pb.dir)
    return dc !== 0 ? dc : compareFileManagerNames(pa.stem, pb.stem)
  })

  if (resolvedEntries.length === 0) {
    warnings.push('config.yml 中的测试点均未匹配到所选文件，按通用配对导入')
    return { format: 'luogu', groups: [], warnings, recognized: true }
  }

  const claimedInputIds = new Set<string>()
  const claimedAnswerIds = new Set<string>()
  for (const item of resolvedEntries) {
    claimedInputIds.add(item.input.id)
    if (item.answer) claimedAnswerIds.add(item.answer.id)
  }

  const withSubtask = resolvedEntries.filter((e) => e.subtaskId !== undefined)
  const withoutSubtask = resolvedEntries.filter((e) => e.subtaskId === undefined)

  const groups: ImportedGroup[] = []

  if (withSubtask.length > 0) {
    const bySubtask = new Map<
      string,
      { id: string | number; items: ResolvedPerCaseConfig[] }
    >()
    for (const item of withSubtask) {
      const idKey = String(item.subtaskId!)
      const bucket = bySubtask.get(idKey) ?? { id: item.subtaskId!, items: [] }
      bucket.items.push(item)
      bySubtask.set(idKey, bucket)
    }
    const sortedSubtasks = [...bySubtask.values()].sort((a, b) =>
      compareSubtaskIds(a.id, b.id),
    )
    for (const bucket of sortedSubtasks) {
      const groupName = `Subtask ${bucket.id}`
      const definedScores = bucket.items
        .map((item) => item.score)
        .filter((s): s is number => s !== undefined)
      const totalScore =
        definedScores.length > 0
          ? definedScores.reduce((acc, cur) => acc + cur, 0)
          : null
      if (totalScore === null) {
        warnings.push(`${groupName} 未在 config.yml 中指定分值`)
      }
      const timeLimitMs = uniformOrMaxLimit(
        bucket.items.map((i) => i.timeLimitMs),
        '时间限制',
        'ms',
        groupName,
        warnings,
      )
      const memoryLimitKb = uniformOrMaxLimit(
        bucket.items.map((i) => i.memoryLimitKb),
        '内存限制',
        'KB',
        groupName,
        warnings,
      )
      groups.push({
        name: groupName,
        score: totalScore,
        scoringType: 'group_min',
        ...(timeLimitMs !== undefined ? { timeLimitMs } : {}),
        ...(memoryLimitKb !== undefined ? { memoryLimitKb } : {}),
        cases: bucket.items.map((item) => ({
          inputId: item.input.id,
          answerId: item.answer?.id ?? null,
        })),
      })
    }

    if (withoutSubtask.length > 0) {
      const baseIndex = groups.length + 1
      const splitCount = appendFidelitySumGroups(
        withoutSubtask,
        (idx) => `Subtask ${baseIndex + idx}`,
        groups,
        warnings,
        (_idx, name) => `${name} 内仅有部分测试点配置了分值，已保留为空待确认`,
      )
      warnings.push(
        splitCount > 1
          ? `有 ${withoutSubtask.length} 个 config.yml 测试点未设置 subtaskId 且分值/限制不一致，已保真拆分为 ${splitCount} 个计分组（从 Subtask ${baseIndex} 起）`
          : `有 ${withoutSubtask.length} 个 config.yml 测试点未设置 subtaskId，已单独归入「Subtask ${baseIndex}」`,
      )
    }
  } else {
    const splitCount = appendFidelitySumGroups(
      withoutSubtask,
      (idx, total) => (total > 1 ? `Group ${idx + 1}` : 'Default'),
      groups,
      warnings,
      (idx) => `第 ${idx + 1} 组内仅有部分测试点配置了分值，已保留为空待确认`,
    )
    if (splitCount > 1) {
      warnings.push(
        `config.yml 未设置 subtaskId 且测试点分值/限制不一致，已按分组保真拆分为 ${splitCount} 组`,
      )
    }
  }

  appendUnclaimedCases(index, claimedInputIds, claimedAnswerIds, groups, warnings)

  return {
    format: 'luogu',
    groups,
    ...(globalTimeMs !== undefined ? { timeLimitMs: globalTimeMs } : {}),
    ...(globalMemoryKb !== undefined ? { memoryLimitKb: globalMemoryKb } : {}),
    warnings,
    recognized: true,
  }
}
