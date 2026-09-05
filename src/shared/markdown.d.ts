declare module 'markdown-it-texmath' {
  import type MarkdownIt from 'markdown-it'
  const plugin: (md: MarkdownIt, options?: { engine: unknown; delimiters: string }) => void
  export default plugin
}
