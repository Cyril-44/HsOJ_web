import type MarkdownIt from 'markdown-it'

type MarkdownToken = ReturnType<MarkdownIt['parse']>[number]

type CellAnchor = {
  openToken: MarkdownToken
  startCol: number
  colspan: number
  span: number
}

function parseSpan(token: MarkdownToken, name: 'colspan' | 'rowspan'): number {
  const raw = token.attrGet(name)
  if (!raw) return 1
  const parsed = Number.parseInt(raw, 10)
  return Number.isInteger(parsed) && parsed > 0 ? parsed : 1
}

function findCloseIndex(
  tokens: readonly MarkdownToken[],
  openIndex: number,
): number {
  let depth = 0
  for (let index = openIndex; index < tokens.length; index += 1) {
    depth += tokens[index]!.nesting
    if (depth === 0) return index
  }
  return -1
}

/**
 * Match a cell whose parsed inline content is solely an unescaped `^`.
 * Escaped (`\^`), code (`` `^` ``), math (`$^$`), or formatted cells do not merge.
 */
function isRowspanMarker(tokens: readonly MarkdownToken[]): boolean {
  if (tokens.length !== 1) return false
  const [inline] = tokens
  if (!inline || inline.type !== 'inline') return false
  if (inline.content.trim() !== '^') return false
  const children = inline.children
  if (!children || children.length !== 1) return false
  const [only] = children
  return (
    Boolean(only) &&
    only.type === 'text' &&
    only.content.trim() === '^' &&
    only.markup === ''
  )
}

function transformRow(
  tokens: readonly MarkdownToken[],
  rowStart: number,
  rowEnd: number,
  anchors: Array<CellAnchor | null>,
): MarkdownToken[] {
  const out: MarkdownToken[] = [tokens[rowStart]!]
  let col = 0
  let index = rowStart + 1

  while (index < rowEnd) {
    const token = tokens[index]!
    if (token.type !== 'td_open' && token.type !== 'th_open') {
      out.push(token)
      index += 1
      continue
    }

    const cellEnd = findCloseIndex(tokens, index)
    if (cellEnd < 0 || cellEnd >= rowEnd) {
      out.push(token)
      index += 1
      continue
    }

    const colspan = parseSpan(token, 'colspan')
    const rowspan = parseSpan(token, 'rowspan')
    const inner = tokens.slice(index + 1, cellEnd)
    const anchor = anchors[col]
    const canMerge =
      token.type === 'td_open' &&
      rowspan === 1 &&
      isRowspanMarker(inner) &&
      Boolean(anchor) &&
      anchor!.startCol === col &&
      anchor!.colspan === colspan

    if (canMerge && anchor) {
      anchor.span += 1
      anchor.openToken.attrSet('rowspan', String(anchor.span))
    } else {
      out.push(token, ...transformTokens(inner), tokens[cellEnd]!)
      const nextAnchor: CellAnchor = {
        openToken: token,
        startCol: col,
        colspan,
        span: rowspan,
      }
      for (let offset = 0; offset < colspan; offset += 1) {
        anchors[col + offset] = nextAnchor
      }
    }

    col += colspan
    index = cellEnd + 1
  }

  for (let trailing = col; trailing < anchors.length; trailing += 1) {
    anchors[trailing] = null
  }
  out.push(tokens[rowEnd]!)
  return out
}

function transformTokens(tokens: readonly MarkdownToken[]): MarkdownToken[] {
  const out: MarkdownToken[] = []
  let index = 0

  while (index < tokens.length) {
    const token = tokens[index]!
    if (token.type !== 'tbody_open') {
      out.push(token)
      index += 1
      continue
    }

    const bodyEnd = findCloseIndex(tokens, index)
    if (bodyEnd < 0 || tokens[bodyEnd]?.type !== 'tbody_close') {
      out.push(token)
      index += 1
      continue
    }

    out.push(token)
    const anchors: Array<CellAnchor | null> = []
    let cursor = index + 1
    while (cursor < bodyEnd) {
      const innerToken = tokens[cursor]!
      if (innerToken.type === 'tr_open') {
        const rowEnd = findCloseIndex(tokens, cursor)
        if (rowEnd > cursor && rowEnd < bodyEnd && tokens[rowEnd]?.type === 'tr_close') {
          out.push(...transformRow(tokens, cursor, rowEnd, anchors))
          cursor = rowEnd + 1
          continue
        }
      }
      out.push(innerToken)
      cursor += 1
    }
    out.push(tokens[bodyEnd]!)
    index = bodyEnd + 1
  }

  return out
}

/** Merge Markdown table body cells containing a standalone `^` into the cell above. */
export function installTableRowspanMerge(md: MarkdownIt) {
  md.core.ruler.after('inline', 'table-rowspan-merge', (state) => {
    state.tokens = transformTokens(state.tokens)
    return true
  })
}
