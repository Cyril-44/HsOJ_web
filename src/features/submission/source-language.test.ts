import { describe, expect, it } from 'vitest'
import {
  defaultSourceLanguage,
  languageForFile,
  sourceForLanguage,
  sourceTemplates,
} from './source-language'
import { highlightCode } from '../../shared/markdown/createMarkdownRenderer'
describe('submission source language', () => {
  it('starts with the C++17 template and switches untouched templates', () => {
    expect(defaultSourceLanguage).toBe('cpp17')
    expect(sourceTemplates[defaultSourceLanguage]).toContain('#include')
    expect(sourceForLanguage(sourceTemplates.cpp17, 'cpp17', 'python3')).toBe(
      sourceTemplates.python3,
    )
    expect(sourceForLanguage('my code\n', 'cpp17', 'go')).toBe('my code\n')
  })
  it('detects supported extensions case-insensitively and otherwise preserves selection', () => {
    for (const name of ['main.cpp', 'main.CC', 'main.cxx', 'main.c++'])
      expect(languageForFile(name, 'go')).toBe('cpp17')
    expect(languageForFile('main.PY', 'cpp17')).toBe('python3')
    expect(languageForFile('main.Go', 'cpp17')).toBe('go')
    for (const name of ['main', 'main.txt', 'main.rs', 'main.cpp.txt'])
      expect(languageForFile(name, 'python3')).toBe('python3')
  })
  it('highlights API language identifiers and escapes source markup', () => {
    expect(highlightCode('int main() { return 0; }', 'cpp17')).toContain(
      'hljs-keyword',
    )
    expect(highlightCode('def main(): pass', 'python3')).toContain(
      'hljs-keyword',
    )
    expect(highlightCode('package main', 'go')).toContain('hljs-keyword')
    expect(
      highlightCode('// <img src=x onerror=alert(1)>', 'cpp17'),
    ).not.toContain('<img')
    expect(highlightCode('<script>bad()</script>', 'unknown')).toBe('')
  })
})
