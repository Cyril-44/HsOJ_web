import type { Locale } from '../../shared/i18n/types'
import type {
  LocalizedContent,
  StatementMode,
  StatementSample,
  StatementSection,
} from './types'

export const statementModes: StatementMode[] = [
  'standard',
  'markdown',
  'pdf',
  'custom',
]
export const supportedLocales: Locale[] = ['zh-CN', 'en-US']
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value))
export function availableContents(contents: LocalizedContent[]) {
  return contents.filter(
    (item) => supportedLocales.includes(item.locale) && item.title.trim(),
  )
}
export function selectContent(contents: LocalizedContent[], preferred: string) {
  const available = availableContents(contents)
  return available.find((item) => item.locale === preferred) ?? available[0]
}
export type LocaleDraft = {
  locale: Locale
  title: string
  mode: StatementMode
  drafts: Partial<Record<StatementMode, LocalizedContent>>
}
export function createLocaleDraft(
  locale: Locale,
  content?: LocalizedContent,
): LocaleDraft {
  const mode = content?.statementMode ?? 'standard'
  return {
    locale,
    title: content?.title ?? '',
    mode,
    drafts: {
      [mode]: clone(content ?? { locale, title: '', statementMode: mode }),
    },
  }
}
export function activeDraft(draft: LocaleDraft): LocalizedContent {
  return (draft.drafts[draft.mode] ??= {
    locale: draft.locale,
    title: draft.title,
    statementMode: draft.mode,
    ...(draft.mode === 'custom'
      ? { sections: [{ type: 'markdown', markdown: '' }] }
      : {}),
  })
}
export function switchMode(draft: LocaleDraft, mode: StatementMode) {
  draft.mode = mode
  activeDraft(draft)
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
  const base = { locale: content.locale, title: content.title.trim() }
  if (!base.title) return base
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
export function serializeDraft(draft: LocaleDraft) {
  return serializeContent({
    ...activeDraft(draft),
    locale: draft.locale,
    title: draft.title,
    statementMode: draft.mode,
  })
}
export function serializeLocales(drafts: LocaleDraft[]) {
  return drafts.filter((draft) => draft.title.trim()).map(serializeDraft)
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
  if (previous.sections && next.sections && previous.sections.length === next.sections.length)
    next.sections = next.sections.map((section, index) =>
      sameJson(section, previous.sections![index]) ? previous.sections![index] : section,
    )
  if (previous.samples && next.samples && previous.samples.length === next.samples.length)
    next.samples = next.samples.map((sample, index) =>
      sameJson(sample, previous.samples![index]) ? previous.samples![index] : sample,
    )
}
