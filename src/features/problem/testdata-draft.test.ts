import { describe, expect, it } from 'vitest'
import {
  assetSummary,
  countCases,
  detectTestCasePairs,
  draftFromRevision,
  draftSignature,
  pairsToDraftCases,
  serializeDraft,
  validateDraft,
  type DraftGroup,
} from './testdata-draft'
import type { TestdataRevision } from './types'

function makeGroup(overrides: Partial<DraftGroup> = {}): DraftGroup {
  return {
    key: overrides.key ?? 'g1',
    name: overrides.name ?? 'default',
    scoreWeight: overrides.scoreWeight ?? 100,
    dependencyGroupNames: overrides.dependencyGroupNames ?? [],
    cases: overrides.cases ?? [],
    ...overrides,
  }
}

describe('detectTestCasePairs（LibreOJ 配对算法移植）', () => {
  const file = (name: string, text = name) => ({ name, size: text.length, text })

  it('同名 .in 与 .out/.ans 配对，.out 优先于 .ans', () => {
    const { pairs, unmatched } = detectTestCasePairs([
      file('1.in'),
      file('1.out'),
      file('1.ans'),
    ])
    expect(pairs).toHaveLength(1)
    expect(pairs[0].output?.name).toBe('1.out')
    expect(unmatched.map((item) => item.name)).toEqual(['1.ans'])
  })

  it('按文件名数字序列自然排序（数字段优先于字母前缀，与 LibreOJ 一致）', () => {
    const { pairs } = detectTestCasePairs([
      file('a10.in'),
      file('a2.in'),
      file('b1-3.in'),
      file('b1-10.in'),
    ])
    expect(pairs.map((pair) => pair.input?.name)).toEqual([
      'b1-3.in',
      'b1-10.in',
      'a2.in',
      'a10.in',
    ])
  })

  it('只有 .in 没有 .out 的文件也生成用例（答案可选）', () => {
    const { pairs } = detectTestCasePairs([file('x.in')])
    expect(pairs).toHaveLength(1)
    expect(pairs[0].output).toBeUndefined()
  })

  it('无关文件进入未配对列表', () => {
    const { unmatched } = detectTestCasePairs([
      file('1.in'),
      file('1.ans'),
      file('checker.cpp'),
    ])
    expect(unmatched.map((item) => item.name)).toEqual(['checker.cpp'])
  })

  it('配对结果转换为 traditional 用例', () => {
    const cases = pairsToDraftCases(
      detectTestCasePairs([file('1.in', 'in-body'), file('1.ans', 'ans-body')]).pairs,
    )
    expect(cases).toHaveLength(1)
    expect(cases[0].type).toBe('traditional')
    expect(cases[0].input).toEqual({ text: 'in-body' })
    expect(cases[0].expectedOutput).toEqual({ text: 'ans-body' })
    expect(cases[0].weight).toBe(1)
  })
})

describe('serializeDraft / validateDraft', () => {
  it('序列化重排 ordinal 并丢弃本地 key', () => {
    const payload = serializeDraft([makeGroup({ name: 'b' }), makeGroup({ name: 'a' })])
    expect(payload.map((group) => group.ordinal)).toEqual([1, 2])
    expect(payload[0]).not.toHaveProperty('key')
    expect(payload[0].cases).not.toHaveProperty('key')
  })

  it('清空数字输入（"" 或非正数）时权重归一化为不提交', () => {
    const group = makeGroup({ name: 'x', scoreWeight: '' as unknown as number })
    group.cases.push({ key: 'c', type: 'traditional', weight: '' as unknown as number })
    const [payload] = serializeDraft([group])
    expect(payload?.scoreWeight).toBeUndefined()
    expect(payload?.cases?.[0]?.weight).toBeUndefined()
  })

  it('空草稿 / 空组名 / 重复组名 / 空分组 / 悬空依赖被检出', () => {
    expect(validateDraft([])).toContain('testdata.validation.noGroups')
    expect(
      validateDraft([makeGroup({ name: '  ' })]),
    ).toContain('testdata.validation.groupNameEmpty')
    expect(
      validateDraft([makeGroup({ name: 'x' }), makeGroup({ name: 'x' })]),
    ).toContain('testdata.validation.groupNameDuplicate')
    expect(validateDraft([makeGroup({ name: 'x' })])).toContain(
      'testdata.validation.emptyGroup',
    )
    expect(
      validateDraft([
        makeGroup({ name: 'a' }),
        makeGroup({ name: 'b', dependencyGroupNames: ['nope'], cases: [{ key: 'c', type: 'traditional' }] }),
      ]),
    ).toContain('testdata.validation.dependencyMissing')
  })

  it('合法草稿无问题', () => {
    const group = makeGroup({
      cases: [{ key: 'c1', type: 'traditional', weight: 2 }],
    })
    expect(validateDraft([group])).toEqual([])
  })
})

describe('draftFromRevision / 脏检测', () => {
  const revision = {
    id: 'r1',
    problemId: 'p1',
    problemRevisionId: 'pr1',
    revisionNo: 1,
    createdBy: 'u1',
    createdAt: '2026-01-01T00:00:00Z',
    publishedAt: null,
    groups: [
      {
        id: 'g1',
        testdataRevisionId: 'r1',
        name: 'samples',
        ordinal: 1,
        scoreWeight: 30,
        cases: [
          {
            id: 'c1',
            testdataRevisionId: 'r1',
            groupId: 'g1',
            ordinal: 1,
            weight: 1,
            type: 'traditional',
            input: { text: 'in' },
            expectedOutput: { text: 'out' },
          },
        ],
      },
    ],
  } as unknown as TestdataRevision

  it('从修订构造草稿并保留资产', () => {
    const draft = draftFromRevision(revision)
    expect(draft).toHaveLength(1)
    expect(draft[0].name).toBe('samples')
    expect(draft[0].cases[0].input).toEqual({ text: 'in' })
    expect(countCases(draft)).toBe(1)
  })

  it('未修改的草稿指纹与序列化一致', () => {
    const draft = draftFromRevision(revision)
    expect(draftSignature(draft)).toBe(JSON.stringify(serializeDraft(draft)))
  })
})

describe('assetSummary', () => {
  it('区分文本资产与 fileId 引用', () => {
    expect(assetSummary({ text: 'abcde' })).toBe('5 chars')
    expect(assetSummary({ fileId: '12345678-90ab-cdef' })).toBe('file:12345678')
    expect(assetSummary(undefined)).toBe('')
  })
})
