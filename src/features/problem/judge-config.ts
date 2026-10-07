export type JudgeAsset =
  { text: string; fileId?: never } | { fileId: string; text?: never }
export type JudgeWrap = { prepend?: JudgeAsset; append?: JudgeAsset }
export type JudgeConfig = {
  checker?:
    | { kind: 'default' | 'token'; source?: never }
    | { kind: 'testlib'; source: JudgeAsset }
  interactor?: JudgeAsset
  communication?:
    | { mode: 'dual_source'; harness?: never; main?: JudgeWrap; partner?: JudgeWrap }
    | { mode: 'single_source'; harness: JudgeAsset; main?: never; partner?: never }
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
  return /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/.test(name) && !name.includes('..')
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
    if (config.checker)
      result.checker =
        config.checker.kind === 'testlib'
          ? { kind: 'testlib', source: asset(config.checker.source) }
          : { kind: config.checker.kind }
  } else if (type === 'interactive' || type === 'communication')
    result.interactor = asset(config.interactor)
  if (type === 'communication') {
    if (!config.communication) throw new Error('judgeConfig.modeRequired')
    result.communication =
      config.communication.mode === 'single_source'
        ? {
            mode: 'single_source',
            harness: asset(config.communication.harness),
          }
        : {
            mode: 'dual_source',
            ...(config.communication.main ? { main: wrapOf(config.communication.main) } : {}),
            ...(config.communication.partner ? { partner: wrapOf(config.communication.partner) } : {}),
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
