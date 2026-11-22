import MarkdownIt from 'markdown-it'
import { describe, expect, it } from 'vitest'
import { installRawHtmlPolicy } from './raw-html-policy'
import { installTableRowspanMerge } from './table-rowspan'

function createMarkdown() {
  const md = new MarkdownIt({ html: true, breaks: true, linkify: true })
  installRawHtmlPolicy(md)
  installTableRowspanMerge(md)
  return md
}

describe('Markdown table vertical rowspan merge (^)', () => {
  it('merges standalone ^ cells upward in the xmxakioidajiba constraints table', () => {
    const md = createMarkdown()
    const source = [
      '| 测试点  | $n$  | $q$  | 特殊性质  |',
      '|:-:|:-:|:-:|:-:|',
      '| $1$  | $\\le 30$  | $=1$  | A   |',
      '| $2 \\sim 3$  | $\\le 2000$ | $\\le 2000$  |  ^ |',
      '| $4 \\sim 6$  | $\\le 4 \\times 10^5$  |  $\\le 4 \\times 10^5$ | ^  |',
      '| $7$  | $\\le 8$  | $\\le 8$  | 无  |',
      '| $8 \\sim 9$  | $\\le 100$  | $\\le 100$  | 无  |',
      '| $10 \\sim 11$  | $\\le 2000$  | $\\le 2000$  | 无  |',
      '| $12 \\sim 15$ | $\\le 4 \\times 10^5$| $=1$ | 无 |',
      '| $16 \\sim 18$ | ^| $\\le 4 \\times 10^5$ | B |',
      '| $19$ | ^|^ |C|',
      '| $20 \\sim 22$ | ^ | ^| D|',
      '| $23 \\sim 24$| $\\le 2 \\times 10^5$ | $\\le 2 \\times 10^5$| 无|',
      '| $25$ | $\\le 4 \\times 10^5$ | $\\le 4 \\times 10^5$| 无|',
    ].join('\n')

    const html = md.render(source)
    const body = html.match(/<tbody>([\s\S]*?)<\/tbody>/)?.[1] ?? ''
    const rows = [...body.matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map(
      (match) => match[1]!,
    )

    expect(rows).toHaveLength(12)
    expect(rows[0]).toContain(
      '<td style="text-align:center" rowspan="3">A</td>',
    )
    expect([...rows[1]!.matchAll(/<td\b/g)]).toHaveLength(3)
    expect([...rows[2]!.matchAll(/<td\b/g)]).toHaveLength(3)
    expect(rows[6]).toContain(
      '<td style="text-align:center" rowspan="4">$\\le 4 \\times 10^5$</td>',
    )
    expect(rows[7]).toContain(
      '<td style="text-align:center" rowspan="3">$\\le 4 \\times 10^5$</td>',
    )
    expect([...rows[7]!.matchAll(/<td\b/g)]).toHaveLength(3)
    expect([...rows[8]!.matchAll(/<td\b/g)]).toHaveLength(2)
    expect([...rows[9]!.matchAll(/<td\b/g)]).toHaveLength(2)
    expect([...rows[10]!.matchAll(/<td\b/g)]).toHaveLength(4)
    expect([...rows[11]!.matchAll(/<td\b/g)]).toHaveLength(4)
    expect(body).not.toContain('>^<')
  })

  it('does not merge headers, first body row, escaped carets, code, math, or formatted text', () => {
    const md = createMarkdown()
    const source = [
      '| ^ | Col 2 | Col 3 | Col 4 | Col 5 | Col 6 |',
      '|---|---|---|---|---|---|',
      '| ^ | A | B | C | D | E |',
      '| 1 | \\^ | `^` | ^^ | **^** | <span>^</span> |',
    ].join('\n')

    const html = md.render(source)
    expect(html).not.toContain('rowspan=')
    expect(html).toContain('<th>^</th>')
    expect(html).toContain('<td>^</td>')
    expect(html).toContain('<td><code>^</code></td>')
    expect(html).toContain('<td>^^</td>')
    expect(html).toContain('<td><strong>^</strong></td>')
    expect(html).toContain('<td><span>^</span></td>')
  })

  it('keeps empty tr rows when an entire row merges upward and isolates separate tables', () => {
    const md = createMarkdown()
    const source = [
      '| A | B |',
      '|---|---|',
      '| 1 | 2 |',
      '| ^ | ^ |',
      '| 3 | ^ |',
      '',
      '> | X | Y |',
      '> |---|---|',
      '> | ^ | top |',
      '> | ^ | ^ |',
    ].join('\n')

    const html = md.render(source)
    const bodies = [...html.matchAll(/<tbody>([\s\S]*?)<\/tbody>/g)].map(
      (match) => match[1]!,
    )
    expect(bodies).toHaveLength(2)

    const firstRows = [...bodies[0]!.matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map(
      (match) => match[1]!.replace(/\n/g, ''),
    )
    expect(firstRows).toHaveLength(3)
    expect(firstRows[0]).toBe('<td rowspan="2">1</td><td rowspan="3">2</td>')
    expect(firstRows[1]).toBe('')
    expect(firstRows[2]).toBe('<td>3</td>')

    const secondRows = [...bodies[1]!.matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map(
      (match) => match[1]!.replace(/\n/g, ''),
    )
    expect(secondRows).toHaveLength(2)
    expect(secondRows[0]).toBe('<td rowspan="2">^</td><td rowspan="2">top</td>')
    expect(secondRows[1]).toBe('')
  })
})
