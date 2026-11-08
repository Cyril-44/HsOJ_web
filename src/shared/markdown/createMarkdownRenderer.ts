import MarkdownIt from 'markdown-it'
import texmath from 'markdown-it-texmath'
import katex from 'katex'
import hljs from 'highlight.js/lib/core'
import bash from 'highlight.js/lib/languages/bash'
import cpp from 'highlight.js/lib/languages/cpp'
import css from 'highlight.js/lib/languages/css'
import go from 'highlight.js/lib/languages/go'
import java from 'highlight.js/lib/languages/java'
import javascript from 'highlight.js/lib/languages/javascript'
import json from 'highlight.js/lib/languages/json'
import python from 'highlight.js/lib/languages/python'
import sql from 'highlight.js/lib/languages/sql'
import typescript from 'highlight.js/lib/languages/typescript'
import xml from 'highlight.js/lib/languages/xml'
import yaml from 'highlight.js/lib/languages/yaml'

const inlineDollarRule = texmath.rules.dollars.inline.find(
  (rule) => rule.name === 'math_inline',
)

if (inlineDollarRule) {
  // markdown-it-texmath intentionally rejects whitespace immediately inside
  // `$...$` to reduce false positives on currency. HsOJ statements are
  // math-first content, so accept readable forms such as `$ a + b $`.
  inlineDollarRule.rex = /\$(\s*(?:[^\s\\]|\S.*?[^\s\\])\s*)\$/gy
}

/** Shared configured instance for renderers that need highlight.js directly. */
export const markdownHighlightInstance = hljs

for (const [name, language] of Object.entries({
  bash,
  cpp,
  css,
  go,
  java,
  javascript,
  json,
  python,
  sql,
  typescript,
  xml,
  yaml,
})) {
  hljs.registerLanguage(name, language)
}

const languageAliases: Record<string, string> = {
  'c++': 'cpp',
  cpp17: 'cpp',
  python3: 'python',
  golang: 'go',
  js: 'javascript',
  py: 'python',
  sh: 'bash',
  shell: 'bash',
  ts: 'typescript',
  yml: 'yaml',
  html: 'xml',
}

export function highlightCode(source: string, rawLanguage: string) {
  const requested = rawLanguage.trim().split(/\s+/)[0]?.toLowerCase() ?? ''
  // 钉死语言引用带版本段（cpp/17、python/3）：去掉 / 再映射 highlight.js。
  const base = requested.split('/')[0]
  const language =
    languageAliases[requested] ??
    languageAliases[base] ??
    (hljs.getLanguage(requested)
      ? requested
      : hljs.getLanguage(base)
        ? base
        : '')

  if (!language) return ''
  try {
    return hljs.highlight(source, {
      language,
      ignoreIllegals: true,
    }).value
  } catch {
    return ''
  }
}

export function createMarkdownRenderer(): MarkdownIt {
  const md = new MarkdownIt({
    html: false,
    linkify: true,
    highlight: highlightCode,
  }).use(texmath, {
    engine: katex,
    delimiters: 'dollars',
  })

  const defaultFence = md.renderer.rules.fence
  md.renderer.rules.fence = (...renderArgs) => {
    const [tokens, index] = renderArgs
    tokens[index].attrJoin('class', 'hljs')
    return defaultFence?.(...renderArgs) ?? ''
  }

  return md
}
