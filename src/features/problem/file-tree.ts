import { compareFileManagerNames } from '../file-manager/file-manager'

/**
 * 题目文件树工具：扁平相对路径列表 → 嵌套树；勾选级联；拖拽配对。
 * 纯函数，供 FileTreePanel 与单测复用。
 */
export type TreeFile = { id: string; path: string; size: number }
export type TreeNode = {
  name: string
  path: string
  file?: TreeFile
  children: Map<string, TreeNode>
}

/** 路径 → 树（目录节点按需创建；排序：目录在前、名称自然序）。 */
export function buildTree(files: TreeFile[]): TreeNode {
  const root: TreeNode = { name: '', path: '', children: new Map() }
  for (const file of files) {
    // 缺路径的条目（旧后端/异常数据）跳过而不是炸掉整棵树的渲染。
    if (typeof file.path !== 'string' || file.path === '') continue
    const segments = file.path.split('/')
    let node = root
    for (let i = 0; i < segments.length; i++) {
      const name = segments[i]!
      const path = segments.slice(0, i + 1).join('/')
      if (i === segments.length - 1) {
        node.children.set(name, { name, path, file, children: new Map() })
        continue
      }
      let child = node.children.get(name)
      if (!child || child.file) {
        // 同名文件让位于目录（文件移入子路径时由后端保证唯一）。
        child ??= { name, path, children: new Map() }
        if (!node.children.get(name)?.file)
          node.children.set(
            name,
            (node.children.get(name) ?? child) as TreeNode,
          )
        child = node.children.get(name)!
      }
      node = child
    }
  }
  return root
}

/** 排序后的目录项（目录在前，名称自然序）。 */
export function sortedNodes(node: TreeNode): TreeNode[] {
  return [...node.children.values()].sort((a, b) => {
    const aDir = a.file ? 1 : 0
    const bDir = b.file ? 1 : 0
    if (aDir !== bDir) return aDir - bDir
    return a.name.localeCompare(b.name, undefined, { numeric: true })
  })
}

/** 与树视图一致的可见行：收起的目录不展开，隐藏 .keep 占位。 */
export function visibleTreeNodes(
  root: TreeNode,
  expanded: Set<string>,
): TreeNode[] {
  return sortedNodes(root).flatMap((node) => {
    if (node.file && node.name === '.keep') return []
    return !node.file && expanded.has(node.path)
      ? [node, ...visibleTreeNodes(node, expanded)]
      : [node]
  })
}

/** 普通点击单选，Ctrl/Command 切换，Shift 从固定锚点选择可见区间。 */
export function selectNodes(
  selected: Set<string>,
  anchor: string | null,
  target: TreeNode,
  rows: TreeNode[],
  modifiers: { ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean },
): { selected: Set<string>; anchor: string } {
  const additive = modifiers.ctrlKey || modifiers.metaKey
  const from = rows.findIndex((row) => row.path === anchor)
  const to = rows.findIndex((row) => row.path === target.path)
  const range = modifiers.shiftKey && from >= 0 && to >= 0
  const targets = range
    ? rows.slice(Math.min(from, to), Math.max(from, to) + 1)
    : [target]
  const ids = targets
    .flatMap(filesUnder)
    .filter((file) => file.path !== '.keep' && !file.path.endsWith('/.keep'))
    .map((file) => file.id)
  const next = new Set(additive ? selected : [])
  const remove = !range && additive && ids.every((id) => selected.has(id))
  for (const id of ids) {
    if (remove) next.delete(id)
    else next.add(id)
  }
  return { selected: next, anchor: range ? anchor! : target.path }
}

/** 某目录下（含子目录）的全部文件。 */
export function filesUnder(node: TreeNode): TreeFile[] {
  if (node.file) return [node.file]
  return [...node.children.values()].flatMap(filesUnder)
}

/** 父目录勾选级联：目录勾选 = 全部子孙文件勾选。 */
export function cascadeSelect(
  selected: Set<string>,
  node: TreeNode,
  checked: boolean,
): Set<string> {
  const next = new Set(selected)
  for (const file of filesUnder(node)) {
    if (checked) next.add(file.id)
    else next.delete(file.id)
  }
  return next
}

export function splitTestdataPath(rawPath: string): {
  dir: string
  stem: string
  role: 'in' | 'out' | 'ans' | null
} {
  const normalized = rawPath.replace(/\\/g, '/').replace(/^\/+/, '')
  const slash = normalized.lastIndexOf('/')
  const dir = slash < 0 ? '' : normalized.slice(0, slash)
  const fileName = slash < 0 ? normalized : normalized.slice(slash + 1)
  if (/\.in$/i.test(fileName))
    return { dir, stem: fileName.slice(0, -3), role: 'in' }
  if (/\.out$/i.test(fileName))
    return { dir, stem: fileName.slice(0, -4), role: 'out' }
  if (/\.ans$/i.test(fileName))
    return { dir, stem: fileName.slice(0, -4), role: 'ans' }
  return { dir, stem: fileName, role: null }
}

export function compareRelativePaths(a: string, b: string): number {
  if (a === b) return 0
  if (!a) return -1
  if (!b) return 1
  const segA = a.split('/')
  const segB = b.split('/')
  const len = Math.min(segA.length, segB.length)
  for (let i = 0; i < len; i++) {
    const cmp = compareFileManagerNames(segA[i]!, segB[i]!)
    if (cmp !== 0) return cmp
  }
  return segA.length - segB.length
}

/** 拖拽载荷：按 (所在目录, 基底名) 隔离配对（X.in + X.out/.ans → 一组，.out 优先 .ans）。 */
export type DragPair = { input: TreeFile | null; answer: TreeFile | null }
export function pairForDrop(files: TreeFile[]): DragPair[] {
  type Bucket = {
    dir: string
    stem: string
    input: TreeFile | null
    answer: TreeFile | null
    answerRole: 'out' | 'ans' | null
  }
  const buckets = new Map<string, Bucket>()
  for (const file of files) {
    const { dir, stem, role } = splitTestdataPath(file.path)
    if (!role) continue
    const key = `${dir}\0${stem}`
    let bucket = buckets.get(key)
    if (!bucket) {
      bucket = { dir, stem, input: null, answer: null, answerRole: null }
      buckets.set(key, bucket)
    }
    if (role === 'in') {
      if (!bucket.input) bucket.input = file
    } else if (role === 'out') {
      if (bucket.answerRole !== 'out') {
        bucket.answer = file
        bucket.answerRole = 'out'
      }
    } else if (!bucket.answer) {
      bucket.answer = file
      bucket.answerRole = 'ans'
    }
  }
  return [...buckets.values()]
    .sort((a, b) => {
      const dirCmp = compareRelativePaths(a.dir, b.dir)
      return dirCmp !== 0 ? dirCmp : compareFileManagerNames(a.stem, b.stem)
    })
    .map(({ input, answer }) => ({ input, answer }))
}

/** 手动编辑回存的自动命名：<组名>-<序号>.in / .ans（组名清洗）。 */
export function autoAssetName(
  groupName: string,
  caseNo: number,
  role: 'input' | 'answer',
): string {
  const safe =
    (groupName || 'case')
      .replace(/[^A-Za-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'case'
  return `${safe}-${caseNo}.${role === 'input' ? 'in' : 'ans'}`
}
