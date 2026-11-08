/** Local, lazy, and deliberately constrained diagram integrations for md-editor-v3. */

const MAX_ECHARTS_OPTION_LENGTH = 40_000
const MAX_ECHARTS_DEPTH = 12
const MAX_MERMAID_SOURCE_LENGTH = 80_000

const forbiddenKeys = new Set([
  '__proto__',
  'prototype',
  'constructor',
  'formatter',
  'renderitem',
  'onclick',
  'onmouseover',
  'image',
  'href',
  'link',
  'url',
  'sublink',
  'graphic',
  'transform',
])
const allowedRootKeys = new Set([
  'title',
  'legend',
  'grid',
  'xAxis',
  'yAxis',
  'series',
  'dataset',
  'color',
  'backgroundColor',
  'animation',
  'aria',
  'tooltip',
  'visualMap',
  'polar',
  'angleAxis',
  'radiusAxis',
  'radar',
])
const unsafeReference =
  /(?:https?:|data:|javascript:|vbscript:|file:|\/\/|image:\s*\/\/|url\s*\(|<\s*script)/i
const unsafeMermaidDirective =
  /(?:^|[;\n])\s*(?:click\b|href\b|image\b|img\b|style\b|classDef\b|linkStyle\b)/im
const unsafeFlowchartClassDirective =
  /(?:^|[;\n])\s*class\s+[\w.-]+(?:\s*,\s*[\w.-]+)*\s+[\w.-]+/im

function validateEChartsValue(value: unknown, depth = 0): void {
  if (depth > MAX_ECHARTS_DEPTH)
    throw new Error('Chart option is too deeply nested')
  if (typeof value === 'string') {
    if (unsafeReference.test(value))
      throw new Error('Chart option contains an external or active reference')
    return
  }
  if (Array.isArray(value)) {
    if (value.length > 10_000)
      throw new Error('Chart option array is too large')
    value.forEach((item) => validateEChartsValue(item, depth + 1))
    return
  }
  if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      if (
        forbiddenKeys.has(key.toLowerCase()) ||
        /^(?:on[a-z]+|.*(?:url|href|link|image|graphic|sublink))$/i.test(key)
      ) {
        throw new Error(`Unsupported chart option: ${key}`)
      }
      validateEChartsValue(item, depth + 1)
    }
  }
}

function parseSafeEChartsOption(
  code: string,
  options?: { element?: HTMLElement },
): Record<string, unknown> {
  try {
    if (code.length > MAX_ECHARTS_OPTION_LENGTH)
      throw new Error('Chart option is too large')
    const value: unknown = JSON.parse(code)
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new Error('Chart option must be a JSON object')
    }
    const option = value as Record<string, unknown>
    for (const key of Object.keys(option)) {
      if (!allowedRootKeys.has(key))
        throw new Error(`Unsupported chart option: ${key}`)
    }
    validateEChartsValue(option)
    if (option.series) {
      const supportedSeries = new Set(['bar', 'line', 'pie', 'scatter'])
      const seriesItems = Array.isArray(option.series)
        ? option.series
        : [option.series]
      for (const series of seriesItems) {
        if (
          series &&
          typeof series === 'object' &&
          !Array.isArray(series) &&
          'type' in series &&
          !supportedSeries.has(String((series as Record<string, unknown>).type))
        ) {
          throw new Error('Unsupported chart series type')
        }
      }
    }

    // Keep every tooltip on ECharts' canvas rich-text path. Caller-provided HTML
    // formatters and DOM rendering are never accepted.
    const suppliedTooltip = option.tooltip
    option.tooltip = {
      ...(suppliedTooltip &&
      typeof suppliedTooltip === 'object' &&
      !Array.isArray(suppliedTooltip)
        ? suppliedTooltip
        : {}),
      show: true,
      renderMode: 'richText',
    }
    const isDark = Boolean(
      options?.element?.closest('.md-editor-dark, .md-editor-preview-dark'),
    )
    if (isDark) {
      const styleAxis = (axis: unknown) => {
        const axes = Array.isArray(axis) ? axis : [axis]
        for (const item of axes) {
          if (!item || typeof item !== 'object' || Array.isArray(item)) continue
          const target = item as Record<string, unknown>
          const axisLabel =
            target.axisLabel && typeof target.axisLabel === 'object'
              ? (target.axisLabel as Record<string, unknown>)
              : {}
          const axisLine =
            target.axisLine && typeof target.axisLine === 'object'
              ? (target.axisLine as Record<string, unknown>)
              : {}
          const splitLine =
            target.splitLine && typeof target.splitLine === 'object'
              ? (target.splitLine as Record<string, unknown>)
              : {}
          const lineStyle =
            axisLine.lineStyle && typeof axisLine.lineStyle === 'object'
              ? (axisLine.lineStyle as Record<string, unknown>)
              : {}
          const splitLineStyle =
            splitLine.lineStyle && typeof splitLine.lineStyle === 'object'
              ? (splitLine.lineStyle as Record<string, unknown>)
              : {}
          target.axisLabel = {
            ...axisLabel,
            color: axisLabel.color ?? '#d1d5db',
          }
          target.axisLine = {
            ...axisLine,
            lineStyle: { ...lineStyle, color: lineStyle.color ?? '#8a93a3' },
          }
          target.splitLine = {
            ...splitLine,
            lineStyle: {
              ...splitLineStyle,
              color: splitLineStyle.color ?? '#424b57',
            },
          }
        }
        return Array.isArray(axis) ? axes : axes[0]
      }
      if (option.xAxis) option.xAxis = styleAxis(option.xAxis)
      if (option.yAxis) option.yAxis = styleAxis(option.yAxis)
    }
    options?.element?.removeAttribute('data-hsoj-chart-fallback')
    return option
  } catch (error) {
    if (options?.element) options.element.dataset.hsojChartFallback = 'true'
    throw error
  }
}

type MermaidApi = {
  initialize: (config: Record<string, unknown>) => void
  render: (
    id: string,
    source: string,
    container?: Element,
  ) => Promise<{ svg: string }>
}

let mermaidModule: Promise<MermaidApi> | undefined
let mermaidConfig: Record<string, unknown> = safeMermaidConfig({})
let mermaidQueue: Promise<void> = Promise.resolve()

async function loadMermaid(): Promise<MermaidApi> {
  // The package ships this prebuilt ESM entry without a matching declaration;
  // its runtime API is narrowed to the two methods used by this adapter.
  // @ts-expect-error Mermaid's prebuilt distribution entry has no declaration file.
  mermaidModule ??= import('mermaid/dist/mermaid.esm.min.mjs').then(
    (module) => module.default as unknown as MermaidApi,
  )
  return mermaidModule
}

function safeMermaidSource(source: string): string {
  if (source.length > MAX_MERMAID_SOURCE_LENGTH)
    throw new Error('Diagram source is too large')
  // Mermaid directives can override security settings; click/href forms add
  // active navigation. Refuse these constructs before the parser sees them.
  if (
    /%%\s*\{|^---\s*$/m.test(source) ||
    /@\s*\{/.test(source) ||
    unsafeMermaidDirective.test(source) ||
    unsafeFlowchartClassDirective.test(source) ||
    /\b(?:img|image)\s*:/i.test(source) ||
    /<\/?[a-z][^>]*>/i.test(source) ||
    unsafeReference.test(source)
  ) {
    throw new Error(
      'Diagram contains a disabled directive, link, or external reference',
    )
  }
  return source
}

/** Apply fixed security settings while preserving only a light/dark theme choice. */
export function safeMermaidConfig(
  base: Record<string, unknown> = {},
): Record<string, unknown> {
  const theme = base.theme === 'dark' ? 'dark' : 'base'
  return {
    startOnLoad: false,
    securityLevel: 'strict',
    htmlLabels: false,
    maxTextSize: MAX_MERMAID_SOURCE_LENGTH,
    maxEdges: 500,
    theme,
    flowchart: { htmlLabels: false, useMaxWidth: true },
    sequence: { useMaxWidth: true },
    suppressErrorRendering: true,
  }
}

const safeSvgElements = new Set([
  'svg',
  'g',
  'path',
  'rect',
  'circle',
  'ellipse',
  'line',
  'polyline',
  'polygon',
  'text',
  'tspan',
  'defs',
  'marker',
  'clipPath',
  'linearGradient',
  'radialGradient',
  'stop',
  'title',
  'desc',
])
const safeSvgAttributes = new Set([
  'xmlns',
  'viewBox',
  'width',
  'height',
  'x',
  'y',
  'dx',
  'dy',
  'x1',
  'x2',
  'y1',
  'y2',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'd',
  'points',
  'transform',
  'class',
  'id',
  'fill',
  'fill-rule',
  'fill-opacity',
  'stroke',
  'stroke-width',
  'stroke-dasharray',
  'stroke-dashoffset',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-opacity',
  'opacity',
  'style',
  'font-size',
  'font-family',
  'font-weight',
  'text-anchor',
  'dominant-baseline',
  'alignment-baseline',
  'marker-start',
  'marker-mid',
  'marker-end',
  'clip-path',
  'offset',
  'stop-color',
  'stop-opacity',
  'gradientUnits',
  'gradientTransform',
  'preserveAspectRatio',
])
const safeStyleProperties = new Set([
  'fill',
  'fill-opacity',
  'fill-rule',
  'stroke',
  'stroke-width',
  'stroke-opacity',
  'stroke-dasharray',
  'stroke-dashoffset',
  'stroke-linecap',
  'stroke-linejoin',
  'opacity',
  'font-size',
  'font-family',
  'font-weight',
  'text-anchor',
  'dominant-baseline',
])

/** Remove active content and external references from generated Mermaid SVG. */
export async function sanitizeMermaidSvg(
  svg: string,
  theme: 'light' | 'dark' = 'light',
): Promise<string> {
  if (
    typeof DOMParser === 'undefined' ||
    typeof XMLSerializer === 'undefined'
  ) {
    throw new Error('SVG sanitization requires a browser DOM')
  }
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml')
  if (
    doc.querySelector('parsererror') ||
    doc.documentElement.localName !== 'svg'
  ) {
    throw new Error('Mermaid returned invalid SVG')
  }
  const visit = (element: Element): void => {
    for (const child of Array.from(element.children)) {
      if (!safeSvgElements.has(child.localName)) child.remove()
      else visit(child)
    }
    for (const attr of Array.from(element.attributes)) {
      const name = attr.name
      const value = attr.value
      if (/^on/i.test(name) || !safeSvgAttributes.has(name)) {
        element.removeAttribute(name)
      } else if (name === 'style') {
        const declarations = value.split(';').flatMap((declaration) => {
          const separator = declaration.indexOf(':')
          if (separator < 1) return []
          const property = declaration.slice(0, separator).trim().toLowerCase()
          const styleValue = declaration.slice(separator + 1).trim()
          if (
            !safeStyleProperties.has(property) ||
            /url\s*\(|expression|@import/i.test(styleValue)
          )
            return []
          return [`${property}:${styleValue}`]
        })
        if (declarations.length)
          element.setAttribute('style', declarations.join(';'))
        else element.removeAttribute('style')
      } else if (
        (name === 'fill' ||
          name === 'stroke' ||
          name === 'clip-path' ||
          name.startsWith('marker-')) &&
        /url\s*\((?!\s*['"]?#[-\w:.]+['"]?\s*\))/i.test(value)
      ) {
        element.removeAttribute(name)
      }
    }
    const inlineStyleHas = (property: string) =>
      (element.getAttribute('style') ?? '')
        .split(';')
        .some(
          (declaration) =>
            declaration
              .slice(0, declaration.indexOf(':'))
              .trim()
              .toLowerCase() === property,
        )
    const setPaint = (property: string, value: string) => {
      if (!element.hasAttribute(property) && !inlineStyleHas(property))
        element.setAttribute(property, value)
    }
    if (
      element.localName === 'g' &&
      element.classList.contains('label') &&
      /^translate\(\s*0\s*,\s*-?[\d.]+\s*\)$/.test(
        element.getAttribute('transform') ?? '',
      )
    ) {
      // Mermaid's generated offset assumes its stylesheet's baseline rules.
      // Keep the standard half-line offset while supplying our own text baseline.
      element.setAttribute('transform', 'translate(0, -12)')
    }
    const dark = theme === 'dark'
    const textColor = dark ? '#e6e8eb' : '#1f2329'
    const borderColor = dark ? '#a0a8b3' : '#b7c0cc'
    const lineColor = dark ? '#b7c0cc' : '#596273'
    if (element.localName === 'text' || element.localName === 'tspan') {
      setPaint('fill', textColor)
      if (
        !element.hasAttribute('text-anchor') &&
        !inlineStyleHas('text-anchor')
      ) {
        element.setAttribute('text-anchor', 'middle')
      }
      if (
        !element.hasAttribute('dominant-baseline') &&
        !inlineStyleHas('dominant-baseline')
      ) {
        element.setAttribute('dominant-baseline', 'middle')
      }
      if (
        !element.hasAttribute('font-family') &&
        !inlineStyleHas('font-family')
      ) {
        element.setAttribute('font-family', 'sans-serif')
      }
    } else if (
      ['rect', 'circle', 'ellipse', 'polygon'].includes(element.localName)
    ) {
      setPaint('fill', dark ? '#2d333d' : '#ffffff')
      setPaint('stroke', borderColor)
      if (
        !element.hasAttribute('stroke-width') &&
        !inlineStyleHas('stroke-width')
      ) {
        element.setAttribute('stroke-width', '1')
      }
    } else if (element.localName === 'path') {
      if (element.classList.contains('arrowMarkerPath')) {
        setPaint('fill', lineColor)
        setPaint('stroke', 'none')
      } else {
        setPaint('fill', 'none')
        setPaint('stroke', lineColor)
      }
    } else if (
      element.localName === 'line' ||
      element.localName === 'polyline'
    ) {
      setPaint('fill', 'none')
      setPaint('stroke', lineColor)
    }
  }
  visit(doc.documentElement)
  const root = doc.documentElement
  const viewBox = root
    .getAttribute('viewBox')
    ?.trim()
    .split(/[\s,]+/)
    .map(Number)
  const naturalWidth =
    viewBox && Number.isFinite(viewBox[2]) && viewBox[2] > 0 ? viewBox[2] : 720
  const renderWidth = Math.min(720, Math.max(320, naturalWidth))
  root.setAttribute('width', String(renderWidth))
  root.setAttribute(
    'style',
    `width:${renderWidth}px;max-width:100%;height:auto`,
  )
  return new XMLSerializer().serializeToString(doc.documentElement)
}

const mermaidAdapter: MermaidApi = {
  initialize(config) {
    mermaidConfig = safeMermaidConfig(config)
  },
  async render(id, source, container) {
    const safeSource = safeMermaidSource(source)
    // Mermaid stores configuration globally. Serialize renders and restore our
    // own constrained config before each render, avoiding cross-editor leakage.
    const renderTask = mermaidQueue.then(async () => {
      const api = await loadMermaid()
      api.initialize(mermaidConfig)
      const result = await api.render(id, safeSource, container)
      return {
        svg: await sanitizeMermaidSvg(
          result.svg,
          mermaidConfig.theme === 'dark' ? 'dark' : 'light',
        ),
      }
    })
    mermaidQueue = renderTask.then(
      () => undefined,
      () => undefined,
    )
    return renderTask
  },
}

export const mermaidExtension = { instance: mermaidAdapter, js: '' }

type EChartsInstance = {
  setOption: (option: Record<string, unknown>) => void
  resize: () => void
  dispose: () => void
}
type EChartsLibrary = {
  init: (el: HTMLElement, theme?: string) => EChartsInstance
  use: (extensions: unknown[]) => void
  registerTheme: (name: string, theme: Record<string, unknown>) => void
}

let echartsModule: Promise<EChartsLibrary> | undefined
async function loadECharts(): Promise<EChartsLibrary> {
  echartsModule ??= Promise.all([
    import('echarts/core'),
    import('echarts/charts'),
    import('echarts/components'),
    import('echarts/renderers'),
  ]).then(([core, charts, components, renderers]) => {
    core.use([
      charts.BarChart,
      charts.LineChart,
      charts.PieChart,
      charts.ScatterChart,
      components.TitleComponent,
      components.LegendComponent,
      components.GridComponent,
      components.TooltipComponent,
      components.DatasetComponent,
      components.TransformComponent,
      components.AriaComponent,
      components.VisualMapComponent,
      components.PolarComponent,
      components.RadarComponent,
      renderers.CanvasRenderer,
    ])
    core.registerTheme('hsoj-safe-dark', {
      backgroundColor: '#1f2329',
      textStyle: { color: '#e6e8eb' },
      title: { textStyle: { color: '#e6e8eb' } },
      legend: { textStyle: { color: '#e6e8eb' } },
      categoryAxis: {
        axisLabel: { color: '#d1d5db' },
        axisLine: { lineStyle: { color: '#8a93a3' } },
        splitLine: { lineStyle: { color: '#424b57' } },
      },
      valueAxis: {
        axisLabel: { color: '#d1d5db' },
        axisLine: { lineStyle: { color: '#8a93a3' } },
        splitLine: { lineStyle: { color: '#424b57' } },
      },
    })
    return core as unknown as EChartsLibrary
  })
  return echartsModule
}

const echartsAdapter = {
  init(el: HTMLElement, theme?: string): EChartsInstance {
    let instance: EChartsInstance | undefined
    let disposed = false
    let pendingOption: Record<string, unknown> | undefined
    let loading: Promise<void> | undefined
    const ensureInstance = () => {
      if (!loading) {
        loading = loadECharts().then((lib) => {
          if (disposed || !el.isConnected) return
          instance = lib.init(
            el,
            theme === 'dark' ? 'hsoj-safe-dark' : undefined,
          )
          if (pendingOption) instance.setOption(pendingOption)
        })
      }
      return loading
    }
    return {
      setOption(option) {
        pendingOption = option
        void ensureInstance().catch(() => {
          if (!disposed) {
            el.dataset.hsojChartFallback = 'true'
            el.title = 'Chart rendering failed'
          }
        })
      },
      resize() {
        instance?.resize()
      },
      dispose() {
        disposed = true
        pendingOption = undefined
        instance?.dispose()
        instance = undefined
      },
    }
  },
}

export const echartsExtension = {
  instance: echartsAdapter,
  js: '',
  parseOption: parseSafeEChartsOption,
}
