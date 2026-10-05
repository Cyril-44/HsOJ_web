import { describe, expect, it } from 'vitest'
import {
  autoAssetName,
  buildTree,
  cascadeSelect,
  filesUnder,
  pairForDrop,
  sortedNodes,
  type TreeFile,
} from './file-tree'

const f = (id: string, path: string): TreeFile => ({ id, path, size: 1 })

describe('file tree utilities', () => {
  it('构建嵌套树：目录在前自然序', () => {
    const root = buildTree([f('a', 'z.txt'), f('b', 'cases/1.in'), f('c', 'cases/sub/2.in')])
    const names = sortedNodes(root).map((n) => (n.file ? n.file.path : n.path + '/'))
    expect(names).toEqual(['cases/', 'z.txt'])
    const cases = sortedNodes(root)[0]!
    expect(sortedNodes(cases).map((n) => n.name)).toEqual(['sub', '1.in'])
  })

  it('filesUnder 收集子孙文件；级联勾选', () => {
    const root = buildTree([f('a', 'x/1.in'), f('b', 'x/2.in'), f('c', 'y/3.in')])
    const xDir = root.children.get('x')!
    expect(filesUnder(xDir).map((file) => file.id)).toEqual(['a', 'b'])
    let selected = cascadeSelect(new Set(), xDir, true)
    expect([...selected].sort()).toEqual(['a', 'b'])
    selected = cascadeSelect(selected, xDir, false)
    expect(selected.size).toBe(0)
  })

  it('拖拽配对：in+out、in+ans、落单答案', () => {
    const pairs = pairForDrop([f('i', 'd/1.in'), f('o', 'd/1.ans'), f('i2', 'd/2.in'), f('o2', 'd/2.out'), f('a', 'd/3.ans')])
    expect(pairs).toContainEqual({ input: { id: 'i', path: 'd/1.in', size: 1 }, answer: { id: 'o', path: 'd/1.ans', size: 1 } })
    expect(pairs.find((p) => p.input?.id === 'i2')?.answer?.id).toBe('o2')
    expect(pairs.find((p) => !p.input && p.answer?.id === 'a')).toBeTruthy()
  })

  it('缺路径/空路径条目不炸树（旧后端兼容）', () => {
    const bad = [{ id: 'x', path: undefined as unknown as string, size: 1 }, { id: 'y', path: '', size: 1 }]
    const root = buildTree([...bad, f('ok', 'a/1.in')])
    expect(sortedNodes(root).map((n) => n.name)).toEqual(['a'])
  })

  it('自动命名清洗组名', () => {
    expect(autoAssetName('Sub 1', 3, 'input')).toBe('Sub-1-3.in')
    expect(autoAssetName('', 1, 'answer')).toBe('case-1.ans')
    expect(autoAssetName('贪心', 2, 'input')).toBe('case-2.in')
  })
})
