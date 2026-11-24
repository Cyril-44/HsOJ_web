import { describe, expect, it } from 'vitest'
import {
  autoAssetName,
  buildTree,
  cascadeSelect,
  filesUnder,
  pairForDrop,
  selectNodes,
  sortedNodes,
  visibleTreeNodes,
  type TreeFile,
} from './file-tree'

const f = (id: string, path: string): TreeFile => ({ id, path, size: 1 })

describe('file manager selection', () => {
  const root = buildTree(
    ['1.in', '2.in', '3.in', '10.in'].map((name) => f(name, name)),
  )
  const rows = visibleTreeNodes(root, new Set())
  const row = (name: string) => rows.find((node) => node.name === name)!

  it('普通点击替换选择，再次点击仍保持单选', () => {
    const old = new Set(['2.in', '3.in'])
    const next = selectNodes(old, '2.in', row('1.in'), rows, {})
    expect([...next.selected]).toEqual(['1.in'])
    expect(next.anchor).toBe('1.in')
    expect([
      ...selectNodes(next.selected, next.anchor, row('1.in'), rows, {})
        .selected,
    ]).toEqual(['1.in'])
    expect([...old]).toEqual(['2.in', '3.in'])
  })

  it('Ctrl/Command 可逐个增选和取消，更新区间锚点', () => {
    let next = selectNodes(new Set(['1.in']), '1.in', row('3.in'), rows, {
      ctrlKey: true,
    })
    expect([...next.selected]).toEqual(['1.in', '3.in'])
    expect(next.anchor).toBe('3.in')
    next = selectNodes(next.selected, next.anchor, row('1.in'), rows, {
      metaKey: true,
    })
    expect([...next.selected]).toEqual(['3.in'])
  })

  it('Shift 按自然排序双向选择，连续 Shift 保留锚点并可缩小区间', () => {
    const first = selectNodes(new Set(['10.in']), '2.in', row('10.in'), rows, {
      shiftKey: true,
    })
    expect([...first.selected]).toEqual(['2.in', '3.in', '10.in'])
    expect(first.anchor).toBe('2.in')
    const smaller = selectNodes(
      first.selected,
      first.anchor,
      row('3.in'),
      rows,
      { shiftKey: true },
    )
    expect([...smaller.selected]).toEqual(['2.in', '3.in'])
    const backward = selectNodes(
      smaller.selected,
      smaller.anchor,
      row('1.in'),
      rows,
      { shiftKey: true },
    )
    expect([...backward.selected]).toEqual(['1.in', '2.in'])
  })

  it('Ctrl+Shift 保留其他选择；缺失或隐藏的锚点退化为新的单选', () => {
    const next = selectNodes(new Set(['10.in']), '1.in', row('2.in'), rows, {
      ctrlKey: true,
      shiftKey: true,
    })
    expect([...next.selected]).toEqual(['10.in', '1.in', '2.in'])
    const fallback = selectNodes(
      next.selected,
      'missing.in',
      row('3.in'),
      rows,
      { shiftKey: true },
    )
    expect([...fallback.selected]).toEqual(['3.in'])
    expect(fallback.anchor).toBe('3.in')
  })

  it('区间顺序与展开状态一致，目录级联选择且隐藏占位文件', () => {
    const root = buildTree([
      f('a', 'cases/1.in'),
      f('b', 'cases/sub/2.in'),
      f('keep', 'cases/.keep'),
      f('c', 'z.in'),
    ])
    expect(visibleTreeNodes(root, new Set()).map((node) => node.path)).toEqual([
      'cases',
      'z.in',
    ])
    const open = visibleTreeNodes(root, new Set(['cases']))
    expect(open.map((node) => node.path)).toEqual([
      'cases',
      'cases/sub',
      'cases/1.in',
      'z.in',
    ])
    const dir = open[0]!
    const next = selectNodes(new Set(['c']), null, dir, open, {})
    expect([...next.selected].sort()).toEqual(['a', 'b'])
    expect([
      ...selectNodes(next.selected, next.anchor, dir, open, { ctrlKey: true })
        .selected,
    ]).toEqual([])
    const hiddenAnchor = selectNodes(
      next.selected,
      'cases/1.in',
      open[open.length - 1]!,
      visibleTreeNodes(root, new Set()),
      { shiftKey: true },
    )
    expect([...hiddenAnchor.selected]).toEqual(['c'])
  })
})

describe('file tree utilities', () => {
  it('构建嵌套树：目录在前自然序', () => {
    const root = buildTree([
      f('a', 'z.txt'),
      f('b', 'cases/1.in'),
      f('c', 'cases/sub/2.in'),
    ])
    const names = sortedNodes(root).map((n) =>
      n.file ? n.file.path : n.path + '/',
    )
    expect(names).toEqual(['cases/', 'z.txt'])
    const cases = sortedNodes(root)[0]!
    expect(sortedNodes(cases).map((n) => n.name)).toEqual(['sub', '1.in'])
  })

  it('filesUnder 收集子孙文件；级联勾选', () => {
    const root = buildTree([
      f('a', 'x/1.in'),
      f('b', 'x/2.in'),
      f('c', 'y/3.in'),
    ])
    const xDir = root.children.get('x')!
    expect(filesUnder(xDir).map((file) => file.id)).toEqual(['a', 'b'])
    let selected = cascadeSelect(new Set(), xDir, true)
    expect([...selected].sort()).toEqual(['a', 'b'])
    selected = cascadeSelect(selected, xDir, false)
    expect(selected.size).toBe(0)
  })

  it('拖拽配对：in+out、in+ans、落单答案', () => {
    const pairs = pairForDrop([
      f('i', 'd/1.in'),
      f('o', 'd/1.ans'),
      f('i2', 'd/2.in'),
      f('o2', 'd/2.out'),
      f('a', 'd/3.ans'),
    ])
    expect(pairs).toContainEqual({
      input: { id: 'i', path: 'd/1.in', size: 1 },
      answer: { id: 'o', path: 'd/1.ans', size: 1 },
    })
    expect(pairs.find((p) => p.input?.id === 'i2')?.answer?.id).toBe('o2')
    expect(pairs.find((p) => !p.input && p.answer?.id === 'a')).toBeTruthy()
  })

  it('批量拖拽按自然序排列输入和答案配对及落单答案', () => {
    const files = [
      f('input10', 'data10.in'),
      f('answer2', 'data2.ans'),
      f('answer10', 'data10.out'),
      f('input2', 'data2.in'),
      f('answer1', 'data1.ans'),
      f('input1', 'data1.in'),
      f('answer3', 'data3.ans'),
      f('unrelated', 'notes.txt'),
    ]

    expect(pairForDrop(files)).toEqual([
      { input: files[5], answer: files[4] },
      { input: files[3], answer: files[1] },
      { input: null, answer: files[6] },
      { input: files[0], answer: files[2] },
    ])
    expect(files.map((file) => file.id)).toEqual([
      'input10', 'answer2', 'answer10', 'input2', 'answer1', 'input1', 'answer3', 'unrelated',
    ])
  })

  it('多子目录同时拖入时按目录隔离配对，不覆盖同名且不跨目录错配', () => {
    const sub1In = f('s1-in', 'sub1/1.in')
    const sub1Ans = f('s1-ans', 'sub1/1.ans')
    const sub2In = f('s2-in', 'sub2/1.in')
    const sub2Ans = f('s2-ans', 'sub2/1.ans')
    const sub10In = f('s10-in', 'sub10/1.in')
    const sub10Out = f('s10-out', 'sub10/1.out')
    expect(
      pairForDrop([sub10Out, sub10In, sub2In, sub1Ans, sub1In, sub2Ans]),
    ).toEqual([
      { input: sub1In, answer: sub1Ans },
      { input: sub2In, answer: sub2Ans },
      { input: sub10In, answer: sub10Out },
    ])

    // 两子目录各缺一侧时绝不跨目录错配
    const onlyInA = f('only-a', 'dirA/1.in')
    const onlyAnsB = f('only-b', 'dirB/1.ans')
    expect(pairForDrop([onlyInA, onlyAnsB])).toEqual([
      { input: onlyInA, answer: null },
      { input: null, answer: onlyAnsB },
    ])

    // 同目录内 .out 优先于 .ans（不依赖遍历顺序）
    const inFile = f('in', 'd/1.in')
    const ansFile = f('ans', 'd/1.ans')
    const outFile = f('out', 'd/1.out')
    expect(pairForDrop([inFile, ansFile, outFile])).toEqual([
      { input: inFile, answer: outFile },
    ])
  })

  it('缺路径/空路径条目不炸树（旧后端兼容）', () => {
    const bad = [
      { id: 'x', path: undefined as unknown as string, size: 1 },
      { id: 'y', path: '', size: 1 },
    ]
    const root = buildTree([...bad, f('ok', 'a/1.in')])
    expect(sortedNodes(root).map((n) => n.name)).toEqual(['a'])
  })

  it('自动命名清洗组名', () => {
    expect(autoAssetName('Sub 1', 3, 'input')).toBe('Sub-1-3.in')
    expect(autoAssetName('', 1, 'answer')).toBe('case-1.ans')
    expect(autoAssetName('贪心', 2, 'input')).toBe('case-2.in')
  })
})
