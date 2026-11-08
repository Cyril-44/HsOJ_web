import { describe, expect, it } from 'vitest'
import {
  echartsExtension,
  mermaidExtension,
  safeMermaidConfig,
} from './diagram-assets'

describe('diagram assets', () => {
  it('accepts ordinary JSON chart options and forces rich text tooltips', () => {
    const parse = echartsExtension.parseOption
    for (const type of ['bar', 'line', 'pie', 'scatter']) {
      const option = parse(
        JSON.stringify({
          title: { text: 'Results' },
          tooltip: { trigger: 'axis', renderMode: 'html' },
          xAxis: { type: 'category', data: ['A', 'B'] },
          yAxis: { type: 'value' },
          series: [{ type, name: 'Score', data: [3, 5] }],
        }),
      )
      expect(option.tooltip).toMatchObject({
        trigger: 'axis',
        renderMode: 'richText',
      })
    }
  })

  it('rejects executable syntax, prototype keys, external assets, and unsupported types', () => {
    const parse = echartsExtension.parseOption
    for (const source of [
      '(()=>{globalThis.pwned=true})()',
      '{"series":[{"type":"bar","data":[1]}],"tooltip":{"formatter":"x"}}',
      '{"series":[{"type":"bar","data":[1]}],"backgroundColor":"url(https://evil.test/a)"}',
      '{"__proto__":{"polluted":true}}',
      '{"series":[{"type":"custom","renderItem":"x"}]}',
    ]) {
      expect(() => parse(source)).toThrow()
    }
    expect(
      (globalThis as typeof globalThis & { pwned?: boolean }).pwned,
    ).toBeUndefined()
  })

  it('marks invalid options for the fenced-source fallback and adds readable dark axes', () => {
    const dataset: Record<string, string> = {}
    const element = {
      dataset,
      closest: () => ({}),
      removeAttribute: (name: string) => {
        if (name === 'data-hsoj-chart-fallback')
          delete dataset.hsojChartFallback
      },
    } as unknown as HTMLElement
    expect(() =>
      echartsExtension.parseOption('(()=>{ throw new Error("bad") })()', {
        element,
      }),
    ).toThrow()
    expect(element.dataset.hsojChartFallback).toBe('true')

    const option = echartsExtension.parseOption(
      JSON.stringify({ xAxis: { type: 'category' }, yAxis: { type: 'value' } }),
      { element },
    )
    expect(option.xAxis).toMatchObject({
      axisLabel: { color: '#d1d5db' },
      axisLine: { lineStyle: { color: '#8a93a3' } },
      splitLine: { lineStyle: { color: '#424b57' } },
    })
    expect(element.dataset.hsojChartFallback).toBeUndefined()
  })

  it('rejects Mermaid config directives, navigation, frontmatter, and image syntax before rendering', async () => {
    for (const source of [
      '%%{init: {"securityLevel":"loose"}}%%\ngraph TD; A-->B',
      'graph TD\nclick A "https://evil.test"',
      '---\nconfig:\n  securityLevel: loose\n---\ngraph TD; A-->B',
      'architecture-beta\n  service x(image:"./x.png")',
      'architecture-beta\n  service x\n  x@{"img": "/probe.svg"}',
      'graph TD; A-->B; style A fill:red',
      'graph TD; A-->B; class A customStyle',
      'graph TD; A["<img src=x onerror=alert(1)>"]-->B',
    ]) {
      await expect(
        mermaidExtension.instance.render('unsafe', source),
      ).rejects.toThrow()
    }
  })

  it('pins Mermaid to strict, non-HTML labels and only preserves the theme choice', () => {
    expect(
      safeMermaidConfig({
        theme: 'dark',
        securityLevel: 'loose',
        htmlLabels: true,
      }),
    ).toMatchObject({
      theme: 'dark',
      securityLevel: 'strict',
      htmlLabels: false,
      startOnLoad: false,
    })
  })
})
