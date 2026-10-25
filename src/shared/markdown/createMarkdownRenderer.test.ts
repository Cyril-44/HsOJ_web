import { describe, expect, it } from 'vitest'
import { createMarkdownRenderer, highlightCode } from './createMarkdownRenderer'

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

  it('highlights canonical submission language references and escapes source markup', () => {
    for (const language of ['cpp/14', 'cpp/17', 'cpp/20', 'cpp17'])
      expect(highlightCode('int main() { return 0; }', language)).toContain('hljs-keyword')
    for (const language of ['python/3', 'python3'])
      expect(highlightCode('def main(): pass', language)).toContain('hljs-keyword')
    expect(highlightCode('package main', 'go')).toContain('hljs-keyword')
    expect(highlightCode('// <img src=x onerror=alert(1)>', 'cpp/17')).not.toContain('<img')
    expect(highlightCode('<script>bad()</script>', 'unknown')).toBe('')
  })
})

function rendereredCode(html: string): string {
  return html.replace(/<[^>]+>/g, '')
}
