declare module 'markdown-it-texmath' {
  import type MarkdownIt from 'markdown-it'
  const plugin: ((
    md: MarkdownIt,
    options?: { engine: unknown; delimiters: string | string[] },
  ) => void) & {
    rules: Record<string, { inline: { name: string; rex: RegExp }[] }>
  }
  export default plugin
}
