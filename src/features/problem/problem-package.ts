/**
 * 题目数据包识别：把题目文件空间里选中的文件导成测试数据工作台文档。
 *
 * 支持的布局（按文件名模式自动识别，元数据文件存在时细化分组/计分）：
 * - 洛谷 / SYZOJ / Hydro：`X.in` + `X.out`/`X.ans` 平面配对（Hydro 的
 *   `problem.yaml` 出现时提供时间/内存提示，测试点仍按配对生成）；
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
  if (/\.in$/i.test(name)) return 'in'
  if (/\.out$/i.test(name)) return 'out'
  if (/\.ans$/i.test(name)) return 'ans'
  return null
}

/** 平面配对：基底名 → 输入/答案文件。落单的输入保留（answer=null）。 */
function pairFiles(files: PackageFile[]) {
  const inputs = new Map<string, PackageFile>()
  const answers = new Map<string, PackageFile>()
  const leftovers: PackageFile[] = []
  for (const file of files) {
    const part = role(file.name)
    const base = baseName(file.name)
    if (part === 'in') inputs.set(base, file)
    else if (part === 'out' || part === 'ans') {
      if (!answers.has(base)) answers.set(base, file)
    } else leftovers.push(file)
  }
  const cases: ImportedCase[] = []
  for (const [base, input] of inputs)
    cases.push({ inputId: input.id, answerId: answers.get(base)?.id ?? null })
  return { cases, answers, leftovers }
}

async function parseJson(loader: MetadataLoader, name: string) {
  const raw = await loader(name)
  if (raw === null) return null
  try {
    return JSON.parse(raw) as unknown
  } catch {
    return null
  }
}

async function loadText(loader: MetadataLoader, name: string) {
  return loader(name)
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
  // 元数据文件不必被勾选：只要在题目文件空间里（loader 能取到）就参与识别。
  const has = async (name: string) => {
    if (names.has(name)) return true
    return (await loader(name)) !== null
  }

  // ── LOJ：problem.json（subtasks[].score + cases[]） ──
  if (await has('problem.json')) {
    const meta = (await parseJson(loader, 'problem.json')) as {
      subtasks?: Array<{ score?: number; cases?: string[] }>
      time?: number
      memory?: number
    } | null
    if (meta) {
      const byRole = new Map(selected.map((f) => [`${baseName(f.name)}:${role(f.name)}`, f]))
      const pick = (base: string, part: 'in' | 'out' | 'ans') =>
        byRole.get(`${base}:${part}`)
      const answer = (base: string) =>
        pick(base, 'out') ?? pick(base, 'ans') ?? null
      const groups: ImportedGroup[] = []
      const claimed = new Set<string>()
      for (const [index, subtask] of (meta.subtasks ?? []).entries()) {
        const cases: ImportedCase[] = []
        for (const ref of subtask.cases ?? []) {
          const base = baseName(ref)
          const input = pick(base, 'in')
          if (!input) continue
          claimed.add(base)
          cases.push({ inputId: input.id, answerId: answer(base)?.id ?? null })
        }
        if (cases.length > 0)
          groups.push({
            name: subtask.cases && subtask.cases.length > 0 ? `Subtask ${index + 1}` : '',
            score: subtask.score ?? null,
            cases,
          })
      }
      // 未被 problem.json 覆盖的配对收进兜底分组。
      const rest = pairFiles(
        selected.filter((f) => role(f.name) === 'in' && !claimed.has(baseName(f.name))),
      )
      if (rest.cases.length > 0)
        groups.push({ name: '', score: null, cases: rest.cases })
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
      const byRole = new Map(selected.map((f) => [`${baseName(f.name)}:${role(f.name)}`, f]))
      const pick = (base: string, part: 'in' | 'out' | 'ans') =>
        byRole.get(`${base}:${part}`)
      const answer = (base: string) => pick(base, 'out') ?? pick(base, 'ans') ?? null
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
              cases.push({ inputId: input.id, answerId: answer(testNo)?.id ?? null })
          }
          if (cases.length > 0)
            groups.push({
              name: `Subtask ${subtask}`,
              score: Number(conf.get(`subtask_score_${subtask}`) ?? '') || null,
              cases,
            })
        }
      }
      if (groups.length > 0)
        return { format: 'uoj', groups, warnings }
    }
    warnings.push('problem.conf 解析失败，按通用配对导入')
  }

  // ── Hydro：problem.yaml 只提供提示（时间/内存），配对生成 ──
  if (await has('problem.yaml')) {
    const raw = await loadText(loader, 'problem.yaml')
    const time = /^time:\s*([\d.]+)\w*$/m.exec(raw ?? '')
    const memory = /^memory:\s*(\d+)\w*$/m.exec(raw ?? '')
    const { cases } = pairFiles(selected)
    return {
      format: 'hydro',
      groups: [{ name: '', score: null, cases }],
      timeLimitMs: time ? Math.round(Number(time[1]) * 1000) : undefined,
      memoryLimitKb: memory ? Number(memory[1]) * 1024 : undefined,
      warnings,
    }
  }

  // ── 洛谷 / SYZOJ：纯配对 ──
  const { cases } = pairFiles(selected)
  return { format: 'luogu', groups: [{ name: '', score: null, cases }], warnings }
}

// ── 单测用导出：配对逻辑 ──
export const __testing = { pairFiles }
