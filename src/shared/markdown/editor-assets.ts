import * as mdEditorModule from 'md-editor-v3'
import katex from 'katex'
import origins from '../assets/cdn-origins.json'
import { markdownHighlightInstance } from './highlight'
import {
  getAssetCdn,
  isAssetCdnSelectionEnabled,
  type CdnProvider,
} from '../assets/cdn'
import { installRawHtmlPolicy } from './raw-html-policy'
import { installTableRowspanMerge } from './table-rowspan'
import { highlightCode } from './highlight'
import {
  echartsExtension,
  mermaidExtension,
  safeMermaidConfig,
} from './diagram-assets'

const highlightVersion = '11.11.1'
const katexVersion = '0.16.33'
type ScreenfullAdapter = {
  readonly isEnabled: boolean
  readonly isFullscreen: boolean
  request: () => Promise<void>
  exit: () => Promise<void>
  on: (event: 'change', callback: () => void) => void
}

const screenfullAdapter: ScreenfullAdapter = {
  get isEnabled() {
    return Boolean(document.fullscreenEnabled && document.documentElement.requestFullscreen)
  },
  get isFullscreen() {
    return Boolean(document.fullscreenElement)
  },
  request: async () => {
    await document.documentElement.requestFullscreen?.()
  },
  exit: async () => {
    await document.exitFullscreen?.()
  },
  on: (_event, callback) => {
    document.addEventListener('fullscreenchange', callback)
  },
}

function assetUrls(provider: CdnProvider) {
  if (provider === 'cdnjs') {
    return {
      highlightJs: `${origins.cdnjs}/highlight.js/${highlightVersion}/highlight.min.js`,
      highlightCss: (theme: 'light' | 'dark') =>
        `${origins.cdnjs}/highlight.js/${highlightVersion}/styles/atom-one-${theme}.min.css`,
      katexJs: undefined,
      katexCss: undefined,
    }
  }

  const origin = origins[provider]
  return {
    highlightJs: `${origin}/@highlightjs/cdn-assets@${highlightVersion}/highlight.min.js`,
    highlightCss: (theme: 'light' | 'dark') =>
      `${origin}/@highlightjs/cdn-assets@${highlightVersion}/styles/atom-one-${theme}.min.css`,
    katexJs: `${origin}/katex@${katexVersion}/dist/katex.min.js`,
    katexCss: `${origin}/katex@${katexVersion}/dist/katex.min.css`,
  }
}

/** Configure plugin loaders before its async component is first mounted. */
let configurationPromise: Promise<void> | undefined

export function configureMarkdownEditorAssets(module: {
  config: (options: Record<string, unknown>) => void
}) {
  if (configurationPromise) return configurationPromise
  configurationPromise = configure(module)
  return configurationPromise
}

export function ensureMarkdownEditorReady(): Promise<void> {
  return configureMarkdownEditorAssets(mdEditorModule)
}

async function configure(module: { config: (options: Record<string, unknown>) => void }) {
  const provider = isAssetCdnSelectionEnabled() ? getAssetCdn() : undefined
  const urls = provider ? assetUrls(provider) : undefined
  const useRemoteKatex = Boolean(urls?.katexJs && urls.katexCss)
  const useRemoteHighlight = Boolean(urls)

  if (!useRemoteHighlight) {
    await import('highlight.js/styles/atom-one-light.css')
  }
  if (!useRemoteKatex) await import('katex/dist/katex.min.css')

  module.config({
    markdownItConfig: (md: Parameters<typeof installRawHtmlPolicy>[0]) => {
      installRawHtmlPolicy(md)
      installTableRowspanMerge(md)
      md.set({
        highlight: (source: string, rawLanguage: string) => {
          const language = rawLanguage.trim().split(/\s+/)[0] ?? ''
          const escapedLanguage = md.utils.escapeHtml(language)
          const highlighted = highlightCode(source, language) || md.utils.escapeHtml(source)
          return `<pre><code class="language-${escapedLanguage}" language="${escapedLanguage}">${highlighted}</code></pre>`
        },
      })
    },
    editorExtensions: {
      mermaid: mermaidExtension,
      echarts: echartsExtension,
      highlight: useRemoteHighlight
        ? { js: urls!.highlightJs, css: { atom: { light: urls!.highlightCss('light'), dark: urls!.highlightCss('dark') } } }
        : { instance: markdownHighlightInstance },
      katex: useRemoteKatex
        ? { js: urls!.katexJs, css: urls!.katexCss }
        : { instance: katex },
      screenfull: { instance: screenfullAdapter },
    },
    mermaidConfig: safeMermaidConfig,
    echartsConfig: (base: Record<string, unknown>) => base,
  })

}
