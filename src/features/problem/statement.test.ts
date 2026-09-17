import { describe, expect, it } from 'vitest'
import {
  activeDraft,
  availableContents,
  convertToSections,
  createLocaleDraft,
  moveItem,
  selectContent,
  serializeContent,
  serializeDraft,
  serializeLocales,
  switchMode,
} from './statement'
import type { LocalizedContent, StatementMode } from './types'
const mixed: LocalizedContent = {
  locale: 'zh-CN',
  title: '  标题  ',
  statement: 'body',
  inputSpec: 'input',
  outputSpec: 'output',
  samples: [
    { input: ' 1\n\n', output: '\t2 \n' },
    { input: '', output: '', explanation: '**explain**' },
  ],
  constraints: 'limits',
  pdfFileId: 'pdf-id',
  sections: [{ type: 'markdown', markdown: 'custom' }],
}
describe('statement contract', () => {
  it('omits disabled languages, chooses a matching visible language and supports removing one', () => {
    const drafts = [
      createLocaleDraft('zh-CN', mixed),
      createLocaleDraft('en-US', {
        locale: 'en-US',
        title: ' \t',
        statement: 'hidden',
      }),
    ]
    expect(serializeLocales(drafts).map((item) => item.locale)).toEqual([
      'zh-CN',
    ])
    drafts[1].title = 'English'
    drafts[0].title = ''
    const saved = serializeLocales(drafts)
    expect(selectContent(saved, 'zh-CN')?.locale).toBe('en-US')
    expect(availableContents([mixed, { locale: 'en-US', title: ' ' }])).toEqual(
      [mixed],
    )
    expect(serializeDraft(drafts[0])).toEqual({ locale: 'zh-CN', title: '' })
    drafts[1].title = ''
    expect(serializeLocales(drafts)).toEqual([])
  })
  it.each<StatementMode>(['standard', 'markdown', 'pdf', 'custom'])(
    'whitelists %s fields and roundtrips',
    (mode) => {
      const saved = serializeContent({ ...mixed, statementMode: mode })
      const fields = {
        standard: [
          'statement',
          'inputSpec',
          'outputSpec',
          'samples',
          'constraints',
        ],
        markdown: ['statement'],
        pdf: ['pdfFileId'],
        custom: ['sections'],
      }[mode]
      expect(Object.keys(saved).sort()).toEqual(
        ['locale', 'title', 'statementMode', ...fields].sort(),
      )
      expect(
        serializeDraft(
          createLocaleDraft('zh-CN', JSON.parse(JSON.stringify(saved))),
        ),
      ).toEqual(saved)
    },
  )
  it('keeps every sample whitespace and optional explanation, including empty strings', () => {
    expect(serializeContent(mixed).samples).toEqual(mixed.samples)
    expect(serializeContent(mixed).samples![0]).not.toHaveProperty(
      'explanation',
    )
  })
  it('defaults legacy statements to standard and empty new fields', () => {
    expect(
      serializeContent({
        locale: 'zh-CN',
        title: 'old',
        statement: 'old body',
      }),
    ).toEqual({
      locale: 'zh-CN',
      title: 'old',
      statementMode: 'standard',
      statement: 'old body',
      inputSpec: '',
      outputSpec: '',
      samples: [],
      constraints: '',
    })
  })
  it('keeps separate local drafts and does not convert or overwrite automatically', () => {
    const draft = createLocaleDraft('zh-CN', mixed)
    switchMode(draft, 'markdown')
    expect(activeDraft(draft).statement).toBeUndefined()
    activeDraft(draft).statement = 'entire document'
    switchMode(draft, 'custom')
    activeDraft(draft).sections = [
      { type: 'markdown', markdown: 'saved custom' },
    ]
    switchMode(draft, 'standard')
    expect(serializeDraft(draft).samples).toEqual(mixed.samples)
    switchMode(draft, 'markdown')
    expect(serializeDraft(draft).statement).toBe('entire document')
    switchMode(draft, 'custom')
    expect(serializeDraft(draft).sections![0]).toEqual({
      type: 'markdown',
      markdown: 'saved custom',
    })
  })
  it('converts standard content in display order without mutating the source', () => {
    const before = JSON.stringify(mixed)
    const sections = convertToSections(mixed, {
      statement: 'S',
      input: 'I',
      output: 'O',
      constraints: 'C',
    })
    expect(sections.map((s) => s.type)).toEqual([
      'markdown',
      'markdown',
      'markdown',
      'sample',
      'sample',
      'markdown',
    ])
    expect(sections[3]).toEqual({ type: 'sample', sample: mixed.samples![0] })
    moveItem(sections, 5, 0)
    expect(sections[0].title).toBe('C')
    expect(JSON.stringify(mixed)).toBe(before)
  })
  it('strips foreign fields in sections while preserving order and optional titles', () => {
    const sections = [
      {
        type: 'sample',
        sample: { input: '', output: '\n' },
        markdown: 'stale',
      },
      {
        type: 'pdf',
        title: '',
        pdfFileId: 'id',
        sample: { input: '', output: '' },
      },
      { type: 'markdown', markdown: 'last', pdfFileId: 'stale' },
    ]
    expect(
      serializeContent({
        ...mixed,
        statementMode: 'custom',
        sections,
      } as LocalizedContent).sections,
    ).toEqual([
      { type: 'sample', sample: { input: '', output: '\n' } },
      { type: 'pdf', title: '', pdfFileId: 'id' },
      { type: 'markdown', markdown: 'last' },
    ])
  })
})
