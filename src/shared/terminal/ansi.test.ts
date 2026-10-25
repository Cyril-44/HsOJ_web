import { describe, expect, it } from 'vitest'
import { ansiSpans } from './ansi'

describe('ANSI compilation diagnostics', () => {
  it('preserves text, formatting and line breaks while applying SGR resets', () => {
    const parts = ansiSpans(
      'main.cpp:1: \x1b[1;31merror:\x1b[0m bad\r\n\t\x1b[4m^\x1b[24m\x1b[K',
    )
    expect(parts.map((p) => p.text).join('')).toBe(
      'main.cpp:1: error: bad\n\t^',
    )
    expect(parts.find((p) => p.text === 'error:')?.style).toEqual({
      color: 'var(--ansi-1)',
      fontWeight: '700',
    })
    expect(parts.find((p) => p.text.startsWith(' bad'))?.style).toEqual({})
    expect(parts.find((p) => p.text === '^')?.style.textDecoration).toBe(
      'underline',
    )
  })
  it('supports indexed and RGB foreground/background colours', () => {
    const parts = ansiSpans(
      '\x1b[38;5;196mred\x1b[48;2;10;20;30mbackground\x1b[39;49mplain',
    )
    expect(parts[0].style.color).toBe('rgb(255, 0, 0)')
    expect(parts[1].style.backgroundColor).toBe('rgb(10, 20, 30)')
    expect(parts[2].style).toEqual({})
  })
  it('keeps markup as text and discards terminal titles, links and incomplete controls', () => {
    const parts = ansiSpans(
      '\x1b]0;private title\x07\x1b]8;;https://example.org\x1b\\<img src=x onerror=alert(1)>\x1b]8;;\x1b\\\x1b[31',
    )
    expect(parts.map((p) => p.text).join('')).toBe(
      '<img src=x onerror=alert(1)>',
    )
    expect(parts[0].style).toEqual({})
  })
  it('does not apply malformed or out-of-range colours', () => {
    const parts = ansiSpans('\x1b[38;5;999mtext\x1b[38;2;999;0;0mstill text')
    expect(parts.every((p) => !p.style.color)).toBe(true)
  })
})
