import DOMPurify from 'dompurify'
import type MarkdownIt from 'markdown-it'

const layoutTags = [
  'a', 'abbr', 'b', 'blockquote', 'br', 'caption', 'code', 'dd', 'del',
  'div', 'dl', 'dt', 'em', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr',
  'i', 'ins', 'kbd', 'li', 'ol', 'p', 'pre', 's', 'samp', 'small',
  'span', 'strong', 'sub', 'sup', 'table', 'tbody', 'td', 'tfoot', 'th',
  'thead', 'tr', 'u', 'ul',
]
const layoutAttrs = ['colspan', 'rowspan']

function safeRawHtml(html: string) {
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS: layoutTags,
    ALLOWED_ATTR: layoutAttrs,
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
  })
}

/** Keep raw HTML useful for statement layout while excluding active markup. */
export function installRawHtmlPolicy(md: MarkdownIt) {
  md.core.ruler.after('inline', 'preserve-empty-inline-math', (state) => {
    const preserve = (tokens: typeof state.tokens) => {
      for (const token of tokens) {
        if (token.type === 'math_inline' && token.markup === '$' && /^\s*$/.test(token.content)) {
          token.type = 'text'
          token.tag = ''
          token.content = `${token.markup}${token.content}${token.markup}`
          token.markup = ''
        }
        if (token.children) preserve(token.children)
      }
    }
    preserve(state.tokens)
    return true
  })
  md.renderer.rules.html_block = (tokens, index) => safeRawHtml(tokens[index].content)
  md.renderer.rules.html_inline = (tokens, index) => {
    const input = tokens[index].content
    const allowed = new Set(layoutTags)
    const tagPattern = /<\/?([a-z][a-z0-9-]*)(?:\s[^<>]*?)?\s*\/?>/gi
    let output = ''
    let cursor = 0
    for (const match of input.matchAll(tagPattern)) {
      const start = match.index!
      output += input.slice(cursor, start).replace(/</g, '&lt;').replace(/>/g, '&gt;')
      const tag = match[1]!.toLowerCase()
      if (allowed.has(tag)) {
        const closing = /^<\//.test(match[0])
        const voidTag = tag === 'br' || tag === 'hr'
        if (!closing || !voidTag) output += closing ? `</${tag}>` : `<${tag}>`
      }
      cursor = start + match[0].length
    }
    return output + input.slice(cursor).replace(/</g, '&lt;').replace(/>/g, '&gt;')
  }
}
