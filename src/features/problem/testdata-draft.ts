import type {
  TestCaseGroup,
  TestCaseGroupInput,
  TestCaseInput,
  TestdataRevision,
} from './types'

/**
 * 测试数据草稿的纯函数层（可单测）。
 *
 * 交互模式参考 LibreOJ 的 judge-settings：先在本地编辑完整数据集
 * （分组 + 测试点），最后一次 create/patch 提交整棵 groups 树——
 * 避免细粒度端点每加一个测试点就产生一个不可变修订的问题。
 */

/** 草稿里的分组/用例带本地 key，用于列表渲染与编辑状态跟踪。 */
export type DraftCase = TestCaseInput & { key: string }
export type DraftGroup = Omit<TestCaseGroupInput, 'cases' | 'dependencyGroupNames'> & {
  key: string
  /** 依赖的子任务名（编辑期恒为数组；序列化时空数组省略）。 */
  dependencyGroupNames: string[]
  cases: DraftCase[]
}
let keyCounter = 0
export function draftKey(prefix: string): string {
  keyCounter += 1
  return `${prefix}-${Date.now().toString(36)}-${keyCounter}`
}

export function createDraftGroup(
  partial: Partial<DraftGroup> = {},
): DraftGroup {
  return {
    key: draftKey('group'),
    scoringType: partial.scoringType ?? 'sum',
    name: partial.name ?? '',
    ordinal: partial.ordinal,
    score: 'score' in partial ? partial.score : 100,
    timeLimitMs: partial.timeLimitMs,
    memoryLimitKb: partial.memoryLimitKb,
    dependencyGroupNames: partial.dependencyGroupNames ?? [],
    checkerConfig: partial.checkerConfig,
    cases: partial.cases ?? [],
  }
}

export function createDraftCase(
  partial: Partial<TestCaseInput> = {},
): DraftCase {
  return {
    key: draftKey('case'),
    type: partial.type ?? 'traditional',
    input: partial.input,
    expectedOutput: partial.expectedOutput,
    config: partial.config,
  }
}

/** 从服务端修订构造可编辑草稿。 */
export function draftFromRevision(
  revision: TestdataRevision | null,
): DraftGroup[] {
  if (!revision) return []
  return revision.groups.map((group: TestCaseGroup) =>
    createDraftGroup({
      scoringType: group.scoringType,
      name: group.name,
      ordinal: group.ordinal,
      score: group.score,
      timeLimitMs: group.timeLimitMs,
      memoryLimitKb: group.memoryLimitKb,
      dependencyGroupNames: group.dependencyGroupNames,
      checkerConfig: group.checkerConfig,
      cases: (group.cases ?? []).map((item) =>
        createDraftCase({
          type: item.type,
          input: item.input,
          expectedOutput: item.expectedOutput,
          config: item.config,
        }),
      ),
    }),
  )
}

/** number 输入框清空时会得到 ''，统一归一化：非正数 → 不提交该字段。 */
function positiveOrUndefined(value: number | undefined): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : undefined
}

/**
 * 草稿 → 提交载荷：丢弃本地 key，按数组顺序重排 ordinal（1..n），
 * 清理 undefined 字段。用例顺序即 cases 数组顺序（服务端按提交顺序
 * 分配 ordinal）。
 */
export function serializeDraft(groups: DraftGroup[]): TestCaseGroupInput[] {
  return groups.map((group, index) => ({
    name: group.name.trim(),
    ordinal: index + 1,
    scoringType: group.scoringType ?? 'sum',
    score: positiveOrUndefined(group.score),
    timeLimitMs: positiveOrUndefined(group.timeLimitMs),
    memoryLimitKb: positiveOrUndefined(group.memoryLimitKb),
    dependencyGroupNames:
      group.dependencyGroupNames && group.dependencyGroupNames.length > 0
        ? group.dependencyGroupNames
        : undefined,
    checkerConfig: group.checkerConfig,
    cases: group.cases.map((item) => ({
      type: item.type,
      input: item.input,
      expectedOutput: item.expectedOutput,
      config: item.config,
    })),
  }))
}

/**
 * 分数输入解析：'' → undefined（继承/未设置）；`1/3`、`0.33`、`10` 都接受；
 * 非法输入返回 null（调用方提示）。分母为 0 视为非法。
 */
export function parseScoreInput(raw: string): number | undefined | null {
  const text = raw.trim()
  if (text === '') return undefined
  const fraction = /^(\d+(?:\.\d+)?)[/](\d+(?:\.\d+)?)$/.exec(text)
  if (fraction) {
    const numerator = Number(fraction[1]),
      denominator = Number(fraction[2])
    if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator === 0)
      return null
    return numerator / denominator
  }
  const value = Number(text)
  return Number.isFinite(value) && value >= 0 ? value : null
}

/** 分数展示：整数原样；非整数保留最多 4 位小数（无尾零）。 */
export function formatScoreInput(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) return ''
  if (Number.isInteger(value)) return String(value)
  return String(Number(value.toFixed(4)))
}

export function countCases(groups: DraftGroup[]): number {
  return groups.reduce((total, group) => total + group.cases.length, 0)
}

/** 保存前的草稿校验，返回用户可读的问题列表（i18n key）。 */
export function validateDraft(groups: DraftGroup[]): string[] {
  const problems: string[] = []
  if (groups.length === 0) {
    problems.push('testdata.validation.noGroups')
    return problems
  }
  const names = new Set<string>()
  for (const group of groups) {
    if (!group.name.trim()) problems.push('testdata.validation.groupNameEmpty')
    if (names.has(group.name.trim())) {
      problems.push('testdata.validation.groupNameDuplicate')
    }
    names.add(group.name.trim())
    if (group.cases.length === 0) problems.push('testdata.validation.emptyGroup')
    for (const dep of group.dependencyGroupNames ?? []) {
      if (
        !groups.some((other) => other !== group && other.name.trim() === dep)
      ) {
        problems.push('testdata.validation.dependencyMissing')
      }
    }
  }
  return Array.from(new Set(problems))
}

/** 草稿指纹，用于脏检测（与所选修订序列化对比）。 */
export function draftSignature(groups: DraftGroup[]): string {
  return JSON.stringify(serializeDraft(groups))
}

/* ------------------------- 文件导入配对（移植 LibreOJ） ------------------------- */

export type ImportedFile = {
  name: string
  size: number
  text: string
}

export type DetectedPair = {
  input?: ImportedFile
  output?: ImportedFile
}

export function filenameNumbers(name: string): number[] {
  return (name.match(/\d+/g) ?? []).map(Number)
}

/**
 * LibreOJ detect-testcases 的移植：以 `.in` 为锚点匹配同名 `.out`/`.ans`，
 * 按文件名中的数字序列做自然排序（`a2.in` 排在 `a10.in` 前）。
 */
export function detectTestCasePairs(
  files: ImportedFile[],
): { pairs: DetectedPair[]; unmatched: ImportedFile[] } {
  const normalize = (name: string) => name.toLowerCase()
  const inputs = files.filter((file) => normalize(file.name).endsWith('.in'))
  const outputs = files.filter((file) =>
    ['.out', '.ans'].some((ext) => normalize(file.name).endsWith(ext)),
  )
  const matchedOutputNames = new Set<string>()

  const pairs = inputs.map((input) => {
    const base = normalize(input.name).slice(0, -'.in'.length)
    const output = outputs.find((file) => {
      const name = normalize(file.name)
      return name === `${base}.out` || name === `${base}.ans`
    })
    if (output) matchedOutputNames.add(normalize(output.name))
    return { input, output }
  })

  pairs.sort((a, b) => {
    const numbersA = filenameNumbers(a.input.name)
    const numbersB = filenameNumbers(b.input.name)
    const length = Math.max(numbersA.length, numbersB.length)
    for (let index = 0; index < length; index += 1) {
      const left = numbersA[index] ?? -1
      const right = numbersB[index] ?? -1
      if (left !== right) return left - right
    }
    return a.input.name < b.input.name ? -1 : 1
  })

  const unmatched = files.filter(
    (file) =>
      !inputs.includes(file) &&
      !matchedOutputNames.has(normalize(file.name)),
  )
  return { pairs, unmatched }
}

/** 配对结果 → 用例草稿（traditional，权重 1）。 */
export function pairsToDraftCases(pairs: DetectedPair[]): DraftCase[] {
  return pairs.map((pair) =>
    createDraftCase({
      type: 'traditional',
      input: pair.input ? { text: pair.input.text } : undefined,
      expectedOutput: pair.output ? { text: pair.output.text } : undefined,
    }),
  )
}

/** TestAsset 摘要：字符数 / 文件 UUID 引用。 */
export function assetSummary(
  asset: { text?: string; fileId?: string } | undefined,
): string {
  if (!asset) return ''
  if (asset.fileId) return `file:${asset.fileId.slice(0, 8)}`
  return `${asset.text?.length ?? 0} chars`
}
