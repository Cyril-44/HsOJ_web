import { describe, expect, it } from 'vitest'
import {
  activeDraft,
  applyStatementPreset,
  availableContents,
  convertToSections,
  createBranchDraft,
  moveItem,
  selectContent,
  serializeContent,
  serializeDraft,
  serializeBranches,
  statementToMarkdown,
  validBranchName,
  switchMode,
} from './statement'
import type { LocalizedContent, StatementMode } from './types'
const mixed: LocalizedContent = {
  branch: 'Default-中文',
  language: 'zh-CN',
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
  it('preserves blank-title drafts and their content instead of silently removing branches', () => {
    const drafts = [
      createBranchDraft('Default-中文', mixed),
      createBranchDraft('English', {
        branch: 'English',
        title: ' \t',
        statement: 'hidden',
      }),
    ]
    expect(serializeBranches(drafts).map((item) => item.branch)).toEqual([
      'Default-中文',
      'English',
    ])
    expect(serializeBranches(drafts)[1]).toMatchObject({
      title: '',
      statement: 'hidden',
    })
    drafts[1].title = 'English'
    drafts[0].title = ''
    const saved = serializeBranches(drafts)
    expect(selectContent(saved, 'Default-中文')?.branch).toBe('English')
    expect(
      availableContents([mixed, { branch: 'English', title: ' ' }]),
    ).toEqual([mixed])
    expect(serializeDraft(drafts[0])).toMatchObject({
      branch: 'Default-中文',
      language: 'zh-CN',
      title: '',
      statement: 'body',
      samples: mixed.samples,
    })
    drafts[1].title = ''
    expect(serializeBranches(drafts)).toHaveLength(2)
    drafts[0].title = 'Corrected title'
    expect(serializeDraft(drafts[0])).toMatchObject({
      title: 'Corrected title',
      statement: 'body',
    })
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
        ['branch', 'language', 'title', 'statementMode', ...fields].sort(),
      )
      expect(
        serializeDraft(
          createBranchDraft('Default-中文', JSON.parse(JSON.stringify(saved))),
        ),
      ).toEqual(saved)
    },
  )
  it('applies standard, Markdown, and PDF presets to the selected branch draft', () => {
    const draft = createBranchDraft('Default-中文', mixed)
    draft.mode = 'custom'
    draft.drafts.custom = {
      branch: draft.branch,
      language: draft.language,
      title: draft.title,
      statementMode: 'custom',
      sections: [{ type: 'markdown', markdown: 'old custom' }],
    }

    applyStatementPreset(draft, 'standard')
    expect(draft.mode).toBe('standard')
    expect(Object.keys(draft.drafts)).toEqual(['standard'])
    expect(serializeDraft(draft)).toEqual({
      branch: 'Default-中文',
      language: 'zh-CN',
      title: '标题',
      statementMode: 'standard',
      statement: '',
      inputSpec: '',
      outputSpec: '',
      samples: [{ input: '', output: '' }],
      constraints: '',
    })
    applyStatementPreset(draft, 'markdown')
    expect(draft.mode).toBe('custom')
    expect(Object.keys(draft.drafts)).toEqual(['custom'])
    expect(serializeDraft(draft)).toEqual({
      branch: 'Default-中文',
      language: 'zh-CN',
      title: '标题',
      statementMode: 'custom',
      sections: [{ type: 'markdown', markdown: '' }],
    })
    applyStatementPreset(draft, 'pdf')
    expect(serializeDraft(draft)).toEqual({
      branch: 'Default-中文',
      language: 'zh-CN',
      title: '标题',
      statementMode: 'custom',
      sections: [{ type: 'pdf', pdfFileId: '' }],
    })
  })
  it('keeps every sample whitespace and optional explanation, including empty strings', () => {
    expect(serializeContent(mixed).samples).toEqual(mixed.samples)
    expect(serializeContent(mixed).samples![0]).not.toHaveProperty(
      'explanation',
    )
  })
  it('defaults legacy statements to standard and empty new fields', () => {
    expect(
      serializeContent({
        branch: 'Default-中文',
        title: 'old',
        statement: 'old body',
      }),
    ).toEqual({
      branch: 'Default-中文',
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
    const draft = createBranchDraft('Default-中文', mixed)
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

  it('分支名校验与选择回退', () => {
    expect(validBranchName('Default-中文')).toBe(true)
    expect(validBranchName('AI-中译英-20260930')).toBe(true)
    expect(validBranchName('PDF版')).toBe(true)
    expect(validBranchName('')).toBe(false)
    expect(validBranchName('a/b')).toBe(false)
    expect(validBranchName('\\x00bad'.replace('\\x00', 'a'))).toBe(true)
    expect(validBranchName('长'.repeat(65))).toBe(false)
    expect(validBranchName('长'.repeat(64))).toBe(true)
    // 按分支名选择；未命中回退第一个可用分支。
    expect(selectContent([mixed], '不存在')?.branch).toBe('Default-中文')
    expect(selectContent([mixed], 'Default-中文')?.branch).toBe('Default-中文')
  })
})

describe('statementToMarkdown', () => {
  const headings = {
    statement: '题面',
    input: '输入说明',
    output: '输出说明',
    sampleInput: '样例输入',
    sampleOutput: '样例输出',
    constraints: '约定',
  }

  function extractHeadingsOutsideFences(markdown: string): string[] {
    const result: string[] = []
    let activeFence = ''
    for (const line of markdown.split('\n')) {
      const fenceMatch = line.match(/^(`{3,})/)
      if (fenceMatch) {
        if (!activeFence) activeFence = fenceMatch[1]
        else if (line.trim() === activeFence) activeFence = ''
        continue
      }
      if (!activeFence && /^#{1,6}\s/.test(line)) result.push(line)
    }
    return result
  }

  it('serializes standard mode with an H1 title and H2 section headings', () => {
    const md = statementToMarkdown(
      {
        branch: 'Default',
        title: 'A + B Problem',
        statementMode: 'standard',
        statement: 'Compute `a + b`.',
        inputSpec: 'Two integers.',
        outputSpec: 'Their sum.',
        samples: [{ input: '1 2\n', output: '3\n' }],
        constraints: '$1 \\le a, b \\le 10^9$',
      },
      headings,
    )
    expect(md).toBe(
      [
        '# A + B Problem',
        '## 题面\n\nCompute `a + b`.',
        '## 输入说明\n\nTwo integers.',
        '## 输出说明\n\nTheir sum.',
        '## 样例输入\n\n```\n1 2\n```',
        '## 样例输出\n\n```\n3\n```',
        '## 约定\n\n$1 \\le a, b \\le 10^9$',
      ].join('\n\n'),
    )
    const outsideHeadings = extractHeadingsOutsideFences(md)
    expect(outsideHeadings[0]).toBe('# A + B Problem')
    expect(
      outsideHeadings.slice(1).every((line) => line.startsWith('## ')),
    ).toBe(true)
  })

  it('numbers multiple samples, skips empty placeholders, includes explanations, and widens code fences', () => {
    const md = statementToMarkdown(
      {
        branch: 'Default',
        title: 'Multi Sample',
        statementMode: 'standard',
        statement: 'Line 1',
        inputSpec: '',
        outputSpec: 'Out spec',
        samples: [
          { input: '', output: '' },
          { input: '```\ncode\n```\n', output: '42', explanation: 'Note 1' },
          { input: 'x', output: 'y\n' },
        ],
        constraints: '   ',
      },
      headings,
    )
    expect(md).toBe(
      [
        '# Multi Sample',
        '## 题面\n\nLine 1',
        '## 输出说明\n\nOut spec',
        '## 样例输入 1\n\n````\n```\ncode\n```\n````',
        '## 样例输出 1\n\n```\n42\n```',
        'Note 1',
        '## 样例输入 2\n\n```\nx\n```',
        '## 样例输出 2\n\n```\ny\n```',
      ].join('\n\n'),
    )
    const outsideHeadings = extractHeadingsOutsideFences(md)
    expect(outsideHeadings[0]).toBe('# Multi Sample')
    expect(
      outsideHeadings.slice(1).every((line) => line.startsWith('## ')),
    ).toBe(true)
  })

  it('returns empty string for standard branches with no content', () => {
    expect(
      statementToMarkdown(
        {
          branch: 'Default',
          title: 'Empty',
          statementMode: 'standard',
          statement: '  ',
          inputSpec: '',
          outputSpec: '',
          samples: [{ input: '', output: '' }],
          constraints: '',
        },
        headings,
      ),
    ).toBe('')
  })

  it('serializes markdown mode without duplicating identical H1 title and preserves line-1 indentation', () => {
    expect(
      statementToMarkdown(
        {
          branch: 'MD',
          title: 'Indented Code',
          statementMode: 'markdown',
          statement: '    first line code\n    second line\n\n',
        },
        headings,
      ),
    ).toBe('# Indented Code\n\n    first line code\n    second line')

    expect(
      statementToMarkdown(
        {
          branch: 'MD',
          title: 'Already Titled',
          statementMode: 'markdown',
          statement: '# Already Titled\n\nBody text.',
        },
        headings,
      ),
    ).toBe('# Already Titled\n\nBody text.')

    expect(
      statementToMarkdown(
        {
          branch: 'MD',
          title: 'Blank',
          statementMode: 'markdown',
          statement: ' \n ',
        },
        headings,
      ),
    ).toBe('')
  })

  it('serializes custom sections including convertToSections output and skips PDF sections', () => {
    const sections = convertToSections(
      {
        branch: 'Custom',
        title: 'Custom Problem',
        statementMode: 'standard',
        statement: 'Body',
        inputSpec: 'In',
        outputSpec: 'Out',
        samples: [
          { input: '1', output: '2' },
          { input: '3', output: '4', explanation: 'Because 3 -> 4' },
        ],
        constraints: 'N <= 10',
      },
      {
        statement: headings.statement,
        input: headings.input,
        output: headings.output,
        constraints: headings.constraints,
      },
    )
    sections.push({ type: 'pdf', title: 'Ignored PDF', pdfFileId: 'pdf-1' })
    sections.push({
      type: 'sample',
      title: '交互样例',
      sample: { input: 'ask', output: 'ans' },
    })

    const md = statementToMarkdown(
      {
        branch: 'Custom',
        title: 'Custom Problem',
        statementMode: 'custom',
        sections,
      },
      headings,
    )
    expect(md).toBe(
      [
        '# Custom Problem',
        '## 题面\n\nBody',
        '## 输入说明\n\nIn',
        '## 输出说明\n\nOut',
        '## 样例输入 1\n\n```\n1\n```',
        '## 样例输出 1\n\n```\n2\n```',
        '## 样例输入 2\n\n```\n3\n```',
        '## 样例输出 2\n\n```\n4\n```',
        'Because 3 -> 4',
        '## 约定\n\nN <= 10',
        '## 交互样例',
        '## 样例输入\n\n```\nask\n```',
        '## 样例输出\n\n```\nans\n```',
      ].join('\n\n'),
    )
    expect(md).not.toContain('Ignored PDF')
    const outsideHeadings = extractHeadingsOutsideFences(md)
    expect(outsideHeadings[0]).toBe('# Custom Problem')
    expect(
      outsideHeadings.slice(1).every((line) => line.startsWith('## ')),
    ).toBe(true)

    expect(
      statementToMarkdown(
        {
          branch: 'CustomPDF',
          title: 'Only PDF',
          statementMode: 'custom',
          sections: [{ type: 'pdf', title: 'PDF', pdfFileId: 'pdf-1' }],
        },
        headings,
      ),
    ).toBe('')
  })

  it('returns empty string for pdf mode', () => {
    expect(
      statementToMarkdown(
        {
          branch: 'PDF',
          title: 'PDF Problem',
          statementMode: 'pdf',
          pdfFileId: 'file-1',
        },
        headings,
      ),
    ).toBe('')
  })
})
