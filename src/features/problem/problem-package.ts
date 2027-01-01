import { compareFileManagerNames } from '../file-manager/file-manager'
import { compareRelativePaths, splitTestdataPath, type TreeFile } from './file-tree'
import { buildLuoguConfigPlan } from './luogu-config'

/**
 * 题目数据包识别：把题目文件空间里选中的文件导成测试数据工作台文档。
 *
 * 支持的布局（按文件名模式自动识别，元数据文件存在时细化分组/计分）：
 * - 洛谷：`X.in` + `X.out`/`X.ans` 配对（存在 `config.yml`/`config.yaml` 时解析
 *   子任务、单点/子任务分值、时空限制、依赖关系并给出异常提示）；
 * - Hydro / SYZOJ：`X.in` + `X.out`/`X.ans` 配对（`problem.yaml` 提供时间/内存提示）；
 * - UOJ：`data` 风格 `X_1.in`/`X_1.out` 配对 + `problem.conf`
 *   （n_subtasks、subtask_score_N、in_subtask_N_M）划分子任务；
 * - LOJ：任意基底名配对 + `problem.json`（subtasks[].score 与
 *   cases[] 划分子任务；cases 引用 "cases/X.in" 形式也按基底名匹配）。
 */
export type PackageFile = {
  id: string
  name: string
  size: number
}

export type ImportedCase = { inputId: string; answerId: string | null }
export type ImportedGroup = {
  name: string
  score: number | null
  scoringType?: 'sum' | 'group_min'
  timeLimitMs?: number
  memoryLimitKb?: number
  dependencyGroupNames?: string[]
  cases: ImportedCase[]
}

export type ImportPlan = {
  format: 'loj' | 'uoj' | 'luogu' | 'hydro' | 'syzoj'
  groups: ImportedGroup[]
  timeLimitMs?: number
  memoryLimitKb?: number
  warnings: string[]
}

type MetadataLoader = (name: string) => Promise<string | null>

function baseName(name: string): string {
  return name.replace(/^.*\//, '').replace(/\.(in|out|ans)$/i, '')
}

function role(name: string): 'in' | 'out' | 'ans' | null {
  return splitTestdataPath(name).role
}

/** 路径隔离配对：(所在目录, 基底名) → 输入/答案文件（.out 优先 .ans，绝不跨目录错配）。 */
function pairFiles(files: PackageFile[]) {
  type Bucket = {
    dir: string
    stem: string
    input: PackageFile | null
    answer: PackageFile | null
    answerRole: 'out' | 'ans' | null
  }
  const buckets = new Map<string, Bucket>()
  const leftovers: PackageFile[] = []
  const answers = new Map<string, PackageFile>()

  for (const file of files) {
    const { dir, stem, role: part } = splitTestdataPath(file.name)
    if (!part) {
      leftovers.push(file)
      continue
    }
    const key = `${dir}\0${stem}`
    let bucket = buckets.get(key)
    if (!bucket) {
      bucket = { dir, stem, input: null, answer: null, answerRole: null }
      buckets.set(key, bucket)
    }
    if (part === 'in') {
      if (!bucket.input) bucket.input = file
    } else if (part === 'out') {
      if (bucket.answerRole !== 'out') {
        bucket.answer = file
        bucket.answerRole = 'out'
      }
      answers.set(key, bucket.answer!)
    } else if (!bucket.answer) {
      bucket.answer = file
      bucket.answerRole = 'ans'
      answers.set(key, file)
    }
  }

  const ordered = [...buckets.values()].sort((a, b) => {
    const dc = compareRelativePaths(a.dir, b.dir)
    return dc !== 0 ? dc : compareFileManagerNames(a.stem, b.stem)
  })
  const cases: ImportedCase[] = []
  for (const bucket of ordered) {
    if (!bucket.input) continue
    cases.push({
      inputId: bucket.input.id,
      answerId: bucket.answer?.id ?? null,
    })
  }
  return { cases, answers, leftovers }
}

type LojProblemJson = {
  subtasks?: Array<{ score?: number; cases?: string[] }>
  time?: number
  memory?: number
}

function parseLojJson(raw: string | null): LojProblemJson | null {
  if (raw === null) return null
  try {
    const parsed = JSON.parse(raw) as unknown
    return parsed && typeof parsed === 'object' ? (parsed as LojProblemJson) : null
  } catch {
    return null
  }
}

async function loadText(loader: MetadataLoader, name: string) {
  return loader(name)
}

function parseProblemYamlHints(raw: string | null) {
  const time = /^time:\s*([\d.]+)\s*(ms|s)?$/im.exec(raw ?? '')
  const memory = /^memory:\s*(\d+)\s*(mb|m|kb|k)?$/im.exec(raw ?? '')
  let timeLimitMs: number | undefined
  if (time) {
    const n = Number(time[1])
    if (Number.isFinite(n) && n > 0) {
      timeLimitMs =
        time[2]?.toLowerCase() === 'ms' ? Math.round(n) : Math.round(n * 1000)
    }
  }
  let memoryLimitKb: number | undefined
  if (memory) {
    const n = Number(memory[1])
    if (Number.isFinite(n) && n > 0) {
      const unit = (memory[2] ?? 'm').toLowerCase()
      memoryLimitKb = unit === 'kb' || unit === 'k' ? n : n * 1024
    }
  }
  return { timeLimitMs, memoryLimitKb }
}

function findMatchingSelectedPath(
  selected: PackageFile[],
  candidates: string[],
): string | undefined {
  for (const candidate of candidates) {
    const hit = selected.find((file) => {
      const base = file.name.replace(/^.*\//, '').toLowerCase()
      return base === candidate.toLowerCase()
    })
    if (hit) return hit.name
  }
  return undefined
}

export function packageMetadataLoader(
  selected: PackageFile[],
  files: Array<{ id: string; path: string }>,
  read: MetadataLoader,
): MetadataLoader {
  const byPath = new Map(files.map((file) => [file.path, file.id]))
  const common = selected[0]?.name.split('/').slice(0, -1) ?? []
  for (const file of selected) {
    while (common.length && !file.name.startsWith(common.join('/') + '/'))
      common.pop()
  }
  return async (name) => {
    const clean = name.replace(/^\.\//, '')
    const path = clean.includes('/')
      ? selected.find((file) => file.name === clean)?.name
      : findMatchingSelectedPath(selected, [clean]) ?? [...common, clean].join('/')
    const id = path && byPath.get(path)
    return id ? read(id) : null
  }
}

/**
 * 生成导入方案。`loader` 按文件名取元数据内容（元数据文件通常很小）。
 */
export async function buildImportPlan(
  selected: PackageFile[],
  loader: MetadataLoader,
): Promise<ImportPlan> {
  const warnings: string[] = []
  const names = new Set(selected.map((file) => file.name.replace(/^.*\//, '')))
  // 只探测显式选中的配置和所选文件公共目录下的配置。
  const has = async (name: string) => {
    if (names.has(name)) return true
    return (await loader(name)) !== null
  }

  // ── LOJ：problem.json（subtasks[].score + cases[]） ──
  if (await has('problem.json')) {
    const selectedProblemJson = findMatchingSelectedPath(selected, [
      'problem.json',
    ])
    const jsonText = selectedProblemJson
      ? await loadText(loader, selectedProblemJson)
      : await loadText(loader, 'problem.json')
    const meta = parseLojJson(jsonText)
    if (meta) {
      const configDir = selectedProblemJson
        ? splitTestdataPath(selectedProblemJson).dir
        : ''
      const byDirRole = new Map<string, PackageFile>()
      const byBaseRole = new Map<string, PackageFile[]>()
      for (const file of selected) {
        const info = splitTestdataPath(file.name)
        if (!info.role) continue
        const dirKey = `${info.dir}\0${info.stem}:${info.role}`
        if (!byDirRole.has(dirKey)) byDirRole.set(dirKey, file)
        const baseKey = `${info.stem}:${info.role}`
        const list = byBaseRole.get(baseKey) ?? []
        list.push(file)
        byBaseRole.set(baseKey, list)
      }
      const pick = (
        ref: string,
        part: 'in' | 'out' | 'ans',
        groupLabel: string,
      ) => {
        const cleanRef = ref
          .replace(/\\/g, '/')
          .replace(/^\/+/, '')
          .replace(/^\.\//, '')
        const info = splitTestdataPath(cleanRef)
        if (info.dir) {
          const direct = byDirRole.get(`${info.dir}\0${info.stem}:${part}`)
          if (direct) return direct
          if (configDir) {
            const underConfig = byDirRole.get(
              `${configDir}/${info.dir}\0${info.stem}:${part}`,
            )
            if (underConfig) return underConfig
          }
          warnings.push(`${groupLabel} 引用的测试点「${ref}」未在所选文件中找到`)
          return null
        }
        if (configDir) {
          const underConfig = byDirRole.get(`${configDir}\0${info.stem}:${part}`)
          if (underConfig) return underConfig
        }
        const candidates = byBaseRole.get(`${info.stem}:${part}`) ?? []
        if (candidates.length === 1) return candidates[0]!
        if (candidates.length > 1) {
          warnings.push(
            `${groupLabel} 引用的测试点「${ref}」在多个目录中存在同名文件，已跳过以避免跨目录错配`,
          )
          return null
        }
        warnings.push(`${groupLabel} 引用的测试点「${ref}」未在所选文件中找到`)
        return null
      }
      const answer = (inputFile: PackageFile) => {
        const info = splitTestdataPath(inputFile.name)
        return (
          byDirRole.get(`${info.dir}\0${info.stem}:out`) ??
          byDirRole.get(`${info.dir}\0${info.stem}:ans`) ??
          null
        )
      }
      const groups: ImportedGroup[] = []
      const claimedIds = new Set<string>()
      for (const [index, subtask] of (meta.subtasks ?? []).entries()) {
        const groupLabel = `Subtask ${index + 1}`
        const cases: ImportedCase[] = []
        for (const ref of subtask.cases ?? []) {
          const input = pick(ref, 'in', groupLabel)
          if (!input) continue
          claimedIds.add(input.id)
          const ans = answer(input)
          if (ans) claimedIds.add(ans.id)
          cases.push({
            inputId: input.id,
            answerId: ans?.id ?? null,
          })
        }
        if (cases.length > 0) {
          groups.push({
            name:
              subtask.cases && subtask.cases.length > 0 ? groupLabel : '',
            score: subtask.score ?? null,
            cases,
          })
        } else if ((subtask.cases?.length ?? 0) > 0) {
          warnings.push(`${groupLabel} 未匹配到任何测试点，已跳过`)
        }
      }
      // 未被 problem.json 覆盖的配对收进兜底分组（保留关联 .out/.ans 答案）。
      const rest = pairFiles(selected.filter((f) => !claimedIds.has(f.id)))
      if (rest.cases.length > 0) {
        groups.push({ name: '', score: null, cases: rest.cases })
        warnings.push(
          `有 ${rest.cases.length} 个未在 problem.json 中分组的测试点，已收入兜底分组（未设分）`,
        )
      }
      return {
        format: 'loj',
        groups,
        timeLimitMs: meta.time ? meta.time * 1000 : undefined,
        memoryLimitKb: meta.memory ? meta.memory * 1024 : undefined,
        warnings,
      }
    }
    warnings.push('problem.json 解析失败，按通用配对导入')
  }

  // ── UOJ：problem.conf（n_subtasks + subtask_score_N + in_subtask_N_M） ──
  if (await has('problem.conf')) {
    const raw = await loadText(loader, 'problem.conf')
    if (raw !== null) {
      const conf = new Map<string, string>()
      for (const line of raw.split(/\r?\n/)) {
        const match = /^([A-Za-z0-9_]+)\s*=\s*(.+)$/.exec(line.trim())
        if (match) conf.set(match[1], match[2].trim())
      }
      const nSubtasks = Number(conf.get('n_subtasks') ?? '0') || 0
      const byRole = new Map(
        selected.map((f) => [`${baseName(f.name)}:${role(f.name)}`, f]),
      )
      const pick = (base: string, part: 'in' | 'out' | 'ans') =>
        byRole.get(`${base}:${part}`)
      const answer = (base: string) =>
        pick(base, 'out') ?? pick(base, 'ans') ?? null
      const groups: ImportedGroup[] = []
      if (nSubtasks > 0) {
        // UOJ 通行格式：in_subtask_{测试点号} = 所属子任务列表（逗号/空格分隔）。
        const membership = new Map<string, number>()
        for (const [key, value] of conf) {
          const match = /^in_subtask_(\d+)$/.exec(key)
          if (!match) continue
          for (const subtaskNo of value.split(/[,\s]+/).filter(Boolean))
            membership.set(match[1], Number(subtaskNo))
        }
        for (let subtask = 1; subtask <= nSubtasks; subtask++) {
          const cases: ImportedCase[] = []
          for (const [testNo, subtaskNo] of membership) {
            if (subtaskNo !== subtask) continue
            const input = pick(testNo, 'in')
            if (input)
              cases.push({
                inputId: input.id,
                answerId: answer(testNo)?.id ?? null,
              })
          }
          if (cases.length > 0)
            groups.push({
              name: `Subtask ${subtask}`,
              score: Number(conf.get(`subtask_score_${subtask}`) ?? '') || null,
              cases,
            })
        }
      }
      if (groups.length > 0) return { format: 'uoj', groups, warnings }
    }
    warnings.push('problem.conf 解析失败，按通用配对导入')
  }

  // ── 洛谷 / Hydro：config.yml / config.yaml（子任务、分值、时空限制、依赖与警告） ──
  const selectedConfigPath = findMatchingSelectedPath(selected, [
    'config.yml',
    'config.yaml',
  ])
  let configText: string | null = null
  let configPath = selectedConfigPath ?? 'config.yml'
  if (selectedConfigPath) {
    configText = await loadText(loader, selectedConfigPath)
  } else {
    for (const candidate of ['config.yml', 'config.yaml']) {
      const raw = await loadText(loader, candidate)
      if (raw !== null) {
        configText = raw
        configPath = candidate
        break
      }
    }
  }

  const problemYamlRaw = (await has('problem.yaml'))
    ? await loadText(loader, 'problem.yaml')
    : null
  const problemYamlHints = parseProblemYamlHints(problemYamlRaw)

  if (configText !== null) {
    const treeFiles: TreeFile[] = selected.map((file) => ({
      id: file.id,
      path: file.name,
      size: file.size,
    }))
    const outcome = buildLuoguConfigPlan(
      configText,
      configPath,
      treeFiles,
      problemYamlRaw !== null,
    )
    warnings.push(...outcome.warnings)
    if (outcome.groups.length > 0) {
      return {
        format: outcome.format,
        groups: outcome.groups,
        timeLimitMs: outcome.timeLimitMs ?? problemYamlHints.timeLimitMs,
        memoryLimitKb: outcome.memoryLimitKb ?? problemYamlHints.memoryLimitKb,
        warnings,
      }
    }
  }

  // ── Hydro：problem.yaml 只提供提示（时间/内存），配对生成 ──
  if (problemYamlRaw !== null) {
    const { cases } = pairFiles(selected)
    return {
      format: 'hydro',
      groups: [{ name: '', score: null, cases }],
      timeLimitMs: problemYamlHints.timeLimitMs,
      memoryLimitKb: problemYamlHints.memoryLimitKb,
      warnings,
    }
  }

  // ── 洛谷 / SYZOJ：纯配对 ──
  const { cases } = pairFiles(selected)
  return { format: 'luogu', groups: [{ name: '', score: null, cases }], warnings }
}

// ── 单测用导出：配对逻辑 ──
export const __testing = { pairFiles }
