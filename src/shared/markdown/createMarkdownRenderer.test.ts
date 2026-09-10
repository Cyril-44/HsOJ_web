import { describe, expect, it } from 'vitest'
import { createMarkdownRenderer } from './createMarkdownRenderer'

describe('createMarkdownRenderer', () => {
  it('supports spaces inside single-dollar inline math', () => {
    const rendered = createMarkdownRenderer().render('value $ a + b $ here')

    expect(rendered).toContain('<eq>')
    expect(rendered).toContain(
      'annotation encoding="application/x-tex"> a + b <',
    )
    expect(rendered).not.toContain('$ a + b $')
  })

  it('keeps whitespace-only dollars as plain text', () => {
    const rendered = createMarkdownRenderer().render('price $ $ tax')

    expect(rendered).toContain('$ $')
    expect(rendered).not.toContain('<eq>')
  })

  it('does not transform dollars inside fenced code', () => {
    const rendered = createMarkdownRenderer().render(
      '```\nconst price = `$ ${amount}`\n```\n',
    )

    expect(rendereredCode(rendered)).toContain('$ ${amount}')
    expect(rendered).not.toContain('<eq>')
  })

  it('highlights fenced C++ code', () => {
    const rendered = createMarkdownRenderer().render(
      '```cpp\n#include <iostream>\nint main() { return 0; }\n```\n',
    )

    expect(rendered).toContain('class="hljs language-cpp"')
    expect(rendered).toContain('hljs-meta')
    expect(rendered).toContain('hljs-keyword')
  })

  it('supports common C++ fence aliases', () => {
    const rendered = createMarkdownRenderer().render(
      '```C++\nint main() { return 0; }\n```\n',
    )

    expect(rendered).toContain('class="hljs language-C++"')
    expect(rendered).toContain('hljs-keyword')
  })
})

function rendereredCode(html: string): string {
  return html.replace(/<[^>]+>/g, '')
}
