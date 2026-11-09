import type {
  LocalizedContent,
  StatementMode,
  StatementSample,
  StatementSection,
} from './types'

export const statementPresets = ['standard', 'markdown', 'pdf'] as const
export type StatementPreset = (typeof statementPresets)[number]
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value))
export function availableContents(contents: LocalizedContent[]) {
  return contents.filter((item) => item.branch && item.title.trim())
}
/** 按分支名选择题面版本；未命中或未指定时回退到第一个可用分支。 */
export function selectContent(contents: LocalizedContent[], preferred: string) {
  const available = availableContents(contents)
  return available.find((item) => item.branch === preferred) ?? available[0]
}
export type BranchDraft = {
  /** 稳定选中标识：分支名可改，id 不随重命名变化（选中态/编辑器 key 都用它）。 */
  id: string
  branch: string
  language: string
  title: string
  mode: StatementMode
  drafts: Partial<Record<StatementMode, LocalizedContent>>
}
let nextDraftId = 0
/** 每个分支草稿一个稳定 id；改名不影响选中与编辑器挂载。 */
export function newDraftId() {
  return `branch-${Date.now().toString(36)}-${(nextDraftId++).toString(36)}`
}
export function createBranchDraft(
  branch: string,
  content?: LocalizedContent,
): BranchDraft {
  const mode = content?.statementMode ?? 'standard'
  return {
    id: newDraftId(),
    branch,
    language: content?.language ?? '',
    title: content?.title ?? '',
    mode,
    drafts: {
      [mode]: clone(content ?? { branch, title: '', statementMode: mode }),
    },
  }
}
export function activeDraft(draft: BranchDraft): LocalizedContent {
  return (draft.drafts[draft.mode] ??= {
    branch: draft.branch,
    language: draft.language,
    title: draft.title,
    statementMode: draft.mode,
    ...(draft.mode === 'custom'
      ? { sections: [{ type: 'markdown', markdown: '' }] }
      : {}),
  })
}
export function switchMode(draft: BranchDraft, mode: StatementMode) {
  draft.mode = mode
  activeDraft(draft)
}
/** 分支名合法性（与后端 validBranch 一致）。 */
export function validBranchName(branch: string) {
  const name = branch.trim()
  if (!name || [...name].length > 64) return false
  return !/[\/]|[\x00-\x1f\x7f]/.test(name)
}
function sample(value: StatementSample): StatementSample {
  return {
    input: value.input,
    output: value.output,
    ...(value.explanation === undefined
      ? {}
      : { explanation: value.explanation }),
  }
}
/** Whitelist each shape: inactive mode drafts never enter an API request. */
export function serializeContent(content: LocalizedContent): LocalizedContent {
  const base = {
    branch: content.branch.trim(),
    language: content.language || undefined,
    title: content.title.trim(),
  }
  const statementMode = content.statementMode ?? 'standard'
  switch (statementMode) {
    case 'markdown':
      return { ...base, statementMode, statement: content.statement ?? '' }
    case 'pdf':
      return { ...base, statementMode, pdfFileId: content.pdfFileId ?? '' }
    case 'custom':
      return {
        ...base,
        statementMode,
        sections: (content.sections ?? []).map((section) => {
          const heading =
            section.title === undefined ? {} : { title: section.title }
          switch (section.type) {
            case 'markdown':
              return {
                ...heading,
                type: 'markdown',
                markdown: section.markdown ?? '',
              }
            case 'pdf':
              return { ...heading, type: 'pdf', pdfFileId: section.pdfFileId }
            case 'sample':
              return {
                ...heading,
                type: 'sample',
                sample: sample(section.sample),
              }
          }
        }),
      }
    default:
      return {
        ...base,
        statementMode,
        statement: content.statement ?? '',
        inputSpec: content.inputSpec ?? '',
        outputSpec: content.outputSpec ?? '',
        samples: (content.samples ?? []).map(sample),
        constraints: content.constraints ?? '',
      }
  }
}
export function serializeDraft(draft: BranchDraft) {
  return serializeContent({
    ...activeDraft(draft),
    branch: draft.branch,
    language: draft.language,
    title: draft.title,
    statementMode: draft.mode,
  })
}
export function serializeBranches(drafts: BranchDraft[]) {
  return drafts.map(serializeDraft)
}
export function convertToSections(
  content: LocalizedContent,
  headings: {
    statement: string
    input: string
    output: string
    constraints: string
  },
): StatementSection[] {
  const mode = content.statementMode ?? 'standard'
  if (mode === 'custom') return clone(content.sections ?? [])
  if (mode === 'pdf')
    return [{ type: 'pdf', pdfFileId: content.pdfFileId ?? '' }]
  if (mode === 'markdown')
    return [{ type: 'markdown', markdown: content.statement ?? '' }]
  return [
    {
      type: 'markdown',
      title: headings.statement,
      markdown: content.statement ?? '',
    },
    {
      type: 'markdown',
      title: headings.input,
      markdown: content.inputSpec ?? '',
    },
    {
      type: 'markdown',
      title: headings.output,
      markdown: content.outputSpec ?? '',
    },
    ...(content.samples ?? []).map((value) => ({
      type: 'sample' as const,
      sample: clone(value),
    })),
    {
      type: 'markdown',
      title: headings.constraints,
      markdown: content.constraints ?? '',
    },
  ]
}
/** Presets replace only the selected branch's statement draft. */
export function applyStatementPreset(
  draft: BranchDraft,
  preset: StatementPreset,
) {
  if (preset === 'standard') {
    draft.drafts = {
      standard: {
        branch: draft.branch,
        language: draft.language,
        title: draft.title,
        statementMode: 'standard',
        statement: '',
        inputSpec: '',
        outputSpec: '',
        samples: [{ input: '', output: '' }],
        constraints: '',
      },
    }
    draft.mode = 'standard'
    return
  }
  const metadata = {
    branch: draft.branch,
    language: draft.language,
    title: draft.title,
  }
  const sections: StatementSection[] = [
    preset === 'pdf'
      ? { type: 'pdf', pdfFileId: '' }
      : { type: 'markdown', markdown: '' },
  ]
  draft.drafts = {
    custom: { ...metadata, statementMode: 'custom', sections },
  }
  draft.mode = 'custom'
}

export function moveItem<T>(items: T[], from: number, to: number) {
  if (
    from < 0 ||
    to < 0 ||
    from >= items.length ||
    to >= items.length ||
    from === to
  )
    return
  items.splice(to, 0, items.splice(from, 1)[0])
}

function sameJson(left: unknown, right: unknown) {
  return JSON.stringify(left) === JSON.stringify(right)
}

/**
 * 保存/发布回包会整体深拷贝草稿；逐位比较板块与样例，内容未变的沿用旧对象，
 * 让编辑器的稳定键保持不变（否则每次保存整列表都会重播进出场动画）。
 */
export function reconcileContent(
  previous: LocalizedContent,
  next: LocalizedContent,
): void {
  if (
    previous.sections &&
    next.sections &&
    previous.sections.length === next.sections.length
  )
    next.sections = next.sections.map((section, index) =>
      sameJson(section, previous.sections![index])
        ? previous.sections![index]
        : section,
    )
  if (
    previous.samples &&
    next.samples &&
    previous.samples.length === next.samples.length
  )
    next.samples = next.samples.map((sample, index) =>
      sameJson(sample, previous.samples![index])
        ? previous.samples![index]
        : sample,
    )
}
