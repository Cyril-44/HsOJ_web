import { describe, expect, it } from 'vitest'
import { highlightCode } from './highlight'

describe('Markdown code highlighting', () => {
  it('supports canonical submission language references and common aliases', () => {
    for (const language of ['cpp/14', 'cpp/17', 'cpp/20', 'cpp17', 'C++'])
      expect(highlightCode('int main() { return 0; }', language)).toContain('hljs-keyword')
    for (const language of ['python/3', 'python3'])
      expect(highlightCode('def main(): pass', language)).toContain('hljs-keyword')
    expect(highlightCode('package main', 'go')).toContain('hljs-keyword')
  })

  it('escapes source markup and skips unsupported languages', () => {
    expect(highlightCode('// <img src=x onerror=alert(1)>', 'cpp/17')).not.toContain('<img')
    expect(highlightCode('<script>bad()</script>', 'unknown')).toBe('')
  })
})
