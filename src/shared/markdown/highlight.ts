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

export const markdownHighlightInstance = hljs

for (const [name, language] of Object.entries({
  bash, cpp, css, go, java, javascript, json, python, sql, typescript, xml, yaml,
})) {
  hljs.registerLanguage(name, language)
}

const languageAliases: Record<string, string> = {
  'c++': 'cpp', cpp17: 'cpp', python3: 'python', golang: 'go', js: 'javascript',
  py: 'python', sh: 'bash', shell: 'bash', ts: 'typescript', yml: 'yaml', html: 'xml',
}

export function highlightCode(source: string, rawLanguage: string) {
  const requested = rawLanguage.trim().split(/\s+/)[0]?.toLowerCase() ?? ''
  const base = requested.split('/')[0]
  const language = languageAliases[requested] ?? languageAliases[base] ??
    (hljs.getLanguage(requested) ? requested : hljs.getLanguage(base) ? base : '')
  if (!language) return ''
  try {
    return hljs.highlight(source, { language, ignoreIllegals: true }).value
  } catch {
    return ''
  }
}
