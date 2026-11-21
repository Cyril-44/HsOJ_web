/** One selectable OpenAPI operation rendered as a method button in the tree. */
export type OperationTreeItem = {
  operationId: string
  method: string
  path: string
  family?: string
  /** Shown but not selectable, e.g. an explicit reCAPTCHA exemption. */
  disabled?: boolean
  /** Short marker rendered on the method button, e.g. `V2`. */
  badge?: string
  /** Extra searchable tooltip text. */
  detail?: string
}

export type OperationTreeNode = {
  /** Full path prefix of the deepest merged segment; unique in a tree. */
  key: string
  /** Display label; single-child chains are merged as `a/b/c`. */
  label: string
  operations: OperationTreeItem[]
  children: OperationTreeNode[]
}

export type OperationTreeRow = {
  node: OperationTreeNode
  depth: number
  expanded: boolean
}

const METHOD_ORDER = [
  'GET',
  'HEAD',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
  'OPTIONS',
]

export function methodRank(method: string) {
  const index = METHOD_ORDER.indexOf(method.toUpperCase())
  return index < 0 ? METHOD_ORDER.length : index
}

const isParam = (segment: string) => /^(\{.*\}|:.+)$/.test(segment)

function compareSegments(a: string, b: string) {
  return Number(isParam(a)) - Number(isParam(b)) || a.localeCompare(b)
}

type Draft = {
  key: string
  label: string
  operations: OperationTreeItem[]
  children: Map<string, Draft>
}

/** Group operations by path segments; nodes own the operations at their exact path. */
export function buildOperationTree(
  items: readonly OperationTreeItem[],
): OperationTreeNode[] {
  const root: Draft = {
    key: '',
    label: '',
    operations: [],
    children: new Map(),
  }
  const child = (parent: Draft, segment: string, key: string) => {
    let next = parent.children.get(segment)
    if (!next) {
      next = { key, label: segment, operations: [], children: new Map() }
      parent.children.set(segment, next)
    }
    return next
  }
  for (const item of items) {
    const segments = item.path.split('/').filter(Boolean)
    let node = root
    let key = ''
    for (const segment of segments) {
      key += `/${segment}`
      node = child(node, segment, key)
    }
    if (node === root) node = child(root, '/', '/')
    node.operations.push(item)
  }
  const finish = (draft: Draft): OperationTreeNode => {
    let node: OperationTreeNode = {
      key: draft.key,
      label: draft.label,
      operations: [...draft.operations].sort(
        (a, b) =>
          methodRank(a.method) - methodRank(b.method) ||
          a.operationId.localeCompare(b.operationId),
      ),
      children: [...draft.children.entries()]
        .sort(([a], [b]) => compareSegments(a, b))
        .map(([, value]) => finish(value)),
    }
    while (node.operations.length === 0 && node.children.length === 1) {
      const only = node.children[0]!
      node = { ...only, label: `${node.label}/${only.label}` }
    }
    return node
  }
  return [...root.children.entries()]
    .sort(([a], [b]) => compareSegments(a, b))
    .map(([, value]) => finish(value))
}

export function searchTokens(query: string) {
  return query.trim().toLowerCase().split(/\s+/).filter(Boolean)
}

export function operationMatches(
  item: OperationTreeItem,
  tokens: readonly string[],
) {
  if (!tokens.length) return true
  const haystack = [
    item.method,
    item.path,
    item.operationId,
    item.family ?? '',
    item.detail ?? '',
  ]
    .join(' ')
    .toLowerCase()
  return tokens.every((token) => haystack.includes(token))
}

/** Keep only matching operations and the branches leading to them. */
export function filterOperationTree(
  nodes: readonly OperationTreeNode[],
  tokens: readonly string[],
): OperationTreeNode[] {
  if (!tokens.length) return [...nodes]
  const result: OperationTreeNode[] = []
  for (const node of nodes) {
    const operations = node.operations.filter((item) =>
      operationMatches(item, tokens),
    )
    const children = filterOperationTree(node.children, tokens)
    if (operations.length || children.length)
      result.push({ ...node, operations, children })
  }
  return result
}

/** Operations of a subtree in display order (node first, then children). */
export function collectOperations(
  nodes: readonly OperationTreeNode[],
  expanded?: (node: OperationTreeNode) => boolean,
): OperationTreeItem[] {
  const result: OperationTreeItem[] = []
  const walk = (node: OperationTreeNode) => {
    result.push(...node.operations)
    if (!expanded || expanded(node)) node.children.forEach(walk)
  }
  nodes.forEach(walk)
  return result
}

export function collectKeys(nodes: readonly OperationTreeNode[]): string[] {
  return nodes.flatMap((node) => [node.key, ...collectKeys(node.children)])
}

/** Visible rows of the tree, depth-first. */
export function flattenOperationTree(
  nodes: readonly OperationTreeNode[],
  expanded: (node: OperationTreeNode) => boolean,
  depth = 0,
): OperationTreeRow[] {
  return nodes.flatMap((node) => {
    const open = node.children.length > 0 && expanded(node)
    return [
      { node, depth, expanded: open },
      ...(open ? flattenOperationTree(node.children, expanded, depth + 1) : []),
    ]
  })
}

/** Inclusive range between two IDs in `order`; a missing anchor selects only the target. */
export function rangeBetween(
  order: readonly string[],
  from: string,
  to: string,
): string[] {
  const end = order.indexOf(to)
  if (end < 0) return []
  const start = order.indexOf(from)
  if (start < 0) return [to]
  return order.slice(Math.min(start, end), Math.max(start, end) + 1)
}

/** Split `text` into plain and matching parts for search highlighting. */
export function highlightParts(text: string, tokens: readonly string[]) {
  const lower = text.toLowerCase()
  const marks = new Array<boolean>(text.length).fill(false)
  for (const token of tokens) {
    let index = lower.indexOf(token)
    while (token && index >= 0) {
      marks.fill(true, index, index + token.length)
      index = lower.indexOf(token, index + token.length)
    }
  }
  const parts: Array<{ text: string; match: boolean }> = []
  for (let index = 0; index < text.length; index += 1) {
    const last = parts.at(-1)
    if (last && last.match === marks[index]) last.text += text[index]
    else parts.push({ text: text[index]!, match: marks[index]! })
  }
  return parts
}

/** Apply a selected-ID list to an enabled map, touching only changed keys of `scope`. */
export function applySelection(
  current: Readonly<Record<string, boolean>>,
  scope: readonly string[],
  selected: readonly string[],
): Record<string, boolean> {
  const chosen = new Set(selected)
  const next = { ...current }
  for (const id of scope)
    if (Boolean(next[id]) !== chosen.has(id)) next[id] = chosen.has(id)
  return next
}
