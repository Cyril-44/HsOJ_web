export type TerminalStyle = {
  color?: string
  backgroundColor?: string
  fontWeight?: string
  fontStyle?: string
  textDecoration?: string
  opacity?: string
}
export type TerminalSpan = { text: string; style: TerminalStyle }

function palette(index: number): string {
  if (index < 16) return `var(--ansi-${index})`
  if (index >= 232) {
    const gray = 8 + (index - 232) * 10
    return `rgb(${gray}, ${gray}, ${gray})`
  }
  const n = index - 16
  const levels = [0, 95, 135, 175, 215, 255]
  return `rgb(${levels[Math.floor(n / 36)]}, ${levels[Math.floor(n / 6) % 6]}, ${levels[n % 6]})`
}

/** Interpret SGR styling only. Render the resulting text with Vue interpolation. */
export function ansiSpans(value: string): TerminalSpan[] {
  const spans: TerminalSpan[] = []
  let style: TerminalStyle = {}
  let inverse = false
  let underline = false
  let strike = false
  const append = (text: string) => {
    text = text
      .replace(/\r\n?/g, '\n')
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g, '')
    if (!text) return
    const current = { ...style }
    if (underline || strike)
      current.textDecoration = [
        underline ? 'underline' : '',
        strike ? 'line-through' : '',
      ]
        .filter(Boolean)
        .join(' ')
    if (inverse) {
      current.color = style.backgroundColor || 'var(--surface-muted)'
      current.backgroundColor = style.color || 'var(--text)'
    }
    spans.push({ text, style: current })
  }
  // CSI, OSC (including hyperlink/title controls), and other ESC controls.
  // Incomplete sequences at the end of a byte-limited preview are discarded.
  const controls =
    /\u001b\[[0-?]*[ -/]*(?:[@-~]|$)|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\|$)|\u001b(?:[ -/]*[@-~]|$)/g
  let start = 0
  for (const match of value.matchAll(controls)) {
    append(value.slice(start, match.index))
    start = match.index! + match[0].length
    if (!/^\u001b\[[\d;]*m$/.test(match[0])) continue
    const codes = match[0]
      .slice(2, -1)
      .split(';')
      .map((part) => (part === '' ? 0 : Number(part)))
    for (let i = 0; i < codes.length; i++) {
      const code = codes[i]
      if (code === 0) {
        style = {}
        inverse = underline = strike = false
      } else if (code === 1) style.fontWeight = '700'
      else if (code === 2) style.opacity = '.75'
      else if (code === 3) style.fontStyle = 'italic'
      else if (code === 4) underline = true
      else if (code === 7) inverse = true
      else if (code === 9) strike = true
      else if (code === 22) {
        delete style.fontWeight
        delete style.opacity
      } else if (code === 23) delete style.fontStyle
      else if (code === 24) underline = false
      else if (code === 27) inverse = false
      else if (code === 29) strike = false
      else if (code === 39) delete style.color
      else if (code === 49) delete style.backgroundColor
      else if ((code >= 30 && code <= 37) || (code >= 90 && code <= 97))
        style.color = palette(code < 90 ? code - 30 : code - 90 + 8)
      else if ((code >= 40 && code <= 47) || (code >= 100 && code <= 107))
        style.backgroundColor = palette(code < 100 ? code - 40 : code - 100 + 8)
      else if (code === 38 || code === 48) {
        let color: string | undefined
        const mode = codes[++i]
        if (mode === 5) {
          const index = codes[++i]
          if (Number.isInteger(index) && index >= 0 && index <= 255)
            color = palette(index)
        } else if (mode === 2) {
          const rgb = codes.slice(i + 1, i + 4)
          i += 3
          if (
            rgb.length === 3 &&
            rgb.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)
          )
            color = `rgb(${rgb.join(', ')})`
        }
        if (color) style[code === 38 ? 'color' : 'backgroundColor'] = color
      }
    }
  }
  append(value.slice(start))
  return spans
}
