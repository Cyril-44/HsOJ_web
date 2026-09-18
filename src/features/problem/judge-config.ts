export type JudgeAsset =
  { text: string; fileId?: never } | { fileId: string; text?: never }
export type JudgeConfig = {
  checker?:
    | { kind: 'default' | 'token'; source?: never }
    | { kind: 'testlib'; source: JudgeAsset }
  interactor?: JudgeAsset
  communication?:
    | { mode: 'dual_source'; harness?: never }
    | { mode: 'single_source'; harness: JudgeAsset }
  headers?: { name: string; source: JudgeAsset }[]
  wrap?: { prepend?: JudgeAsset; append?: JudgeAsset }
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
        : { mode: 'dual_source' }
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
