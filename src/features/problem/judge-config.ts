export type JudgeAsset =
  { text: string; fileId?: never } | { fileId: string; text?: never }
export type JudgeWrap = { prepend?: JudgeAsset; append?: JudgeAsset }
export const COMMUNICATION_MODES = [
  'dual_source',
  'shared_source',
  'single_source',
] as const
export type CommunicationMode = (typeof COMMUNICATION_MODES)[number]
export type JudgeAssetRole =
  'interactor' | 'checker' | 'header' | 'harness' | 'prepend' | 'append'
export const communicationInteractorName = (mode: CommunicationMode) =>
  `interactor_${mode}.cpp`

/** Switching activates a different asset; source and wrappers are retained. */
export function switchCommunicationMode(
  config: JudgeConfig,
  mode: CommunicationMode,
) {
  const previous = config.communication ?? { mode: 'dual_source' }
  if (previous.mode === mode) return
  const interactors = { ...previous.interactors }
  if (config.interactor) interactors[previous.mode] = config.interactor
  config.communication = { ...previous, mode, interactors }
  config.interactor = interactors[mode] ?? { text: '' }
}

export function assignJudgeAsset(
  config: JudgeConfig,
  role: JudgeAssetRole,
  file: { id: string; path: string },
) {
  const value: JudgeAsset = { fileId: file.id }
  if (role === 'interactor') {
    config.interactor = value
    if (config.communication) {
      const comm = config.communication
      ;(comm.interactors ??= {})[comm.mode] = value
    }
  } else if (role === 'checker')
    config.checker = { kind: 'testlib', source: value }
  else if (role === 'header') {
    const name = file.path.split('/').pop()!
    if (
      !/^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/.test(name) ||
      name.includes('..')
    )
      throw new Error('judgeConfig.headerInvalid')
    const headers = (config.headers ??= [])
    const existing = headers.find((header) => header.name === name)
    if (existing) existing.source = value
    else headers.push({ name, source: value })
  } else if (role === 'harness') {
    ;(config.communication ??= { mode: 'single_source' }).harness = value
  } else (config.wrap ??= {})[role] = value
}

export type JudgeConfig = {
  checker?:
    | { kind: 'default'; source?: never }
    | { kind: 'testlib'; source: JudgeAsset }
  interactor?: JudgeAsset
  communication?: {
    mode: CommunicationMode
    /** Inactive mode assets remain revisioned and are never executed. */
    interactors?: Partial<Record<CommunicationMode, JudgeAsset>>
    harness?: JudgeAsset
    main?: JudgeWrap
    partner?: JudgeWrap
  }
  headers?: { name: string; source: JudgeAsset }[]
  wrap?: JudgeWrap
  /** 交互/通信题：由 interactor.cpp 直接判题（quitp 给分）。 */
  judgeInInteractor?: boolean
  /** quitp 分数上界（默认 1 = [0,1] 比例；可设 [0,x]）。 */
  scoreMax?: number
  /** 传统题文件 IO：重定向 stdin/stdout 到指定文件名。 */
  fileIO?: { input: string; output: string }
}
export const SOURCE_LIMIT = 1024 * 1024
export function isDualSource(type: string, config?: JudgeConfig) {
  return (
    type === 'communication' && config?.communication?.mode === 'dual_source'
  )
}
export function hasJudgeConfigNotice(type: string, config: JudgeConfig) {
  return (
    type === 'interactive' ||
    type === 'communication' ||
    Boolean(config.headers?.length || config.wrap)
  )
}
export function defaultJudgeConfig(type: string): JudgeConfig {
  if (type === 'interactive') return { interactor: { text: '' } }
  if (type === 'communication')
    return { interactor: { text: '' }, communication: { mode: 'dual_source' } }
  return {}
}
function wrapOf(wrap: JudgeWrap): JudgeWrap {
  const out: JudgeWrap = {}
  if (wrap.prepend) out.prepend = asset(wrap.prepend)
  if (wrap.append) out.append = asset(wrap.append)
  if (!out.prepend && !out.append) throw new Error('judgeConfig.wrapRequired')
  return out
}
/** 文件 IO 名：裸文件名（可含目录？不允许），字母数字._-，防路径逃逸。 */
function fileNameOk(name: string): boolean {
  return (
    /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/.test(name) && !name.includes('..')
  )
}
function asset(value: JudgeAsset | undefined): JudgeAsset {
  if (!value || (value.text !== undefined) === (value.fileId !== undefined))
    throw new Error('judgeConfig.assetInvalid')
  if (value.fileId !== undefined) {
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        value.fileId,
      )
    )
      throw new Error('judgeConfig.assetInvalid')
    return { fileId: value.fileId }
  }
  if (
    !value.text.trim() ||
    new TextEncoder().encode(value.text).length > SOURCE_LIMIT
  )
    throw new Error('judgeConfig.assetInvalid')
  return { text: value.text }
}
/** Explicit shapes exclude inactive fields and unknown/retired backend keys. */
export function serializeJudgeConfig(
  type: string,
  config: JudgeConfig,
): JudgeConfig {
  const result: JudgeConfig = {}
  if (type === 'traditional' || type === 'output_only') {
    if (config.checker?.kind === 'testlib') {
      const source = asset(config.checker.source)
      if (source && (source.fileId || source.text?.trim()))
        result.checker = { kind: 'testlib', source }
    }
  } else if (type === 'interactive' || type === 'communication')
    result.interactor = asset(config.interactor)
  if (type === 'communication') {
    if (!config.communication) throw new Error('judgeConfig.modeRequired')
    const communication = config.communication
    const hasValue = (value?: JudgeAsset) =>
      Boolean(value?.fileId || value?.text?.trim())
    const interactors: Partial<Record<CommunicationMode, JudgeAsset>> = {}
    for (const mode of communication.interactors ? COMMUNICATION_MODES : []) {
      const value =
        mode === communication.mode
          ? config.interactor
          : communication.interactors?.[mode]
      if (hasValue(value)) interactors[mode] = asset(value)
    }
    result.communication = {
      mode: communication.mode,
      ...(Object.keys(interactors).length ? { interactors } : {}),
      ...(hasValue(communication.harness)
        ? { harness: asset(communication.harness) }
        : {}),
      ...(communication.main ? { main: wrapOf(communication.main) } : {}),
      ...(communication.partner
        ? { partner: wrapOf(communication.partner) }
        : {}),
    }
  }
  if (type === 'traditional' && config.fileIO) {
    const input = config.fileIO.input.trim()
    const output = config.fileIO.output.trim()
    if (input || output) {
      if (!fileNameOk(input) || !fileNameOk(output))
        throw new Error('judgeConfig.fileIOName')
      result.fileIO = { input, output }
    }
  }
  // Output Only 不编译：头文件/包装片段即使残留也不下发。
  if (type === 'output_only') return result
  if (type === 'interactive' || type === 'communication') {
    if (config.judgeInInteractor) result.judgeInInteractor = true
    if (config.scoreMax !== undefined && config.scoreMax > 0)
      result.scoreMax = config.scoreMax
  }
  if (config.headers?.length) {
    const names = new Set<string>()
    result.headers = config.headers.map((header) => {
      if (
        !/^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/.test(header.name) ||
        header.name.includes('..') ||
        names.has(header.name)
      )
        throw new Error('judgeConfig.headerInvalid')
      names.add(header.name)
      return { name: header.name, source: asset(header.source) }
    })
  }
  if (config.wrap) {
    if (!config.wrap.prepend && !config.wrap.append)
      throw new Error('judgeConfig.wrapRequired')
    result.wrap = {
      ...(config.wrap.prepend ? { prepend: asset(config.wrap.prepend) } : {}),
      ...(config.wrap.append ? { append: asset(config.wrap.append) } : {}),
    }
  }
  return result
}
export function submissionSources(
  type: string,
  config: JudgeConfig,
  source: string,
  partnerSource: string,
) {
  if (!source.trim() || new TextEncoder().encode(source).length > SOURCE_LIMIT)
    throw new Error('judgeConfig.sourceSize')
  if (!isDualSource(type, config)) return { source }
  if (
    !partnerSource.trim() ||
    new TextEncoder().encode(partnerSource).length > SOURCE_LIMIT
  )
    throw new Error('judgeConfig.partnerRequired')
  return { source, partnerSource }
}
