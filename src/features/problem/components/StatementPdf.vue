<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { fileApi } from '../../file/api'
import {
  createResourceUrl,
  releaseResourceUrl,
  resourceGeneration,
} from '../../../shared/files/resources'
import { getApiErrorMessage } from '../../../shared/api/http'
import type {
  PDFDocumentLoadingTask,
  PDFDocumentProxy,
  RenderTask,
  TextLayer,
} from 'pdfjs-dist'
const props = defineProps<{ fileId: string }>()
const { t } = useI18n()
const canvas = ref<HTMLCanvasElement>()
const textLayerElement = ref<HTMLDivElement>()
const pageNo = ref(1)
const pageCount = ref(0)
const pageWidth = ref(0)
const pageHeight = ref(0)
const loading = ref(false)
const error = ref('')
let version = 0
let url = ''
let task: PDFDocumentLoadingTask | undefined
let document: PDFDocumentProxy | undefined
let renderTask: RenderTask | undefined
let textLayer: TextLayer | undefined
let renderVersion = 0
function clear() {
  version++
  renderVersion++
  renderTask?.cancel()
  renderTask = undefined
  textLayer?.cancel()
  textLayer = undefined
  void task?.destroy()
  task = undefined
  document = undefined
  if (url) releaseResourceUrl(url)
  url = ''
  pageCount.value = 0
  pageWidth.value = 0
  pageHeight.value = 0
  if (canvas.value) canvas.value.width = 0
  textLayerElement.value?.replaceChildren()
}
async function renderPage() {
  renderTask?.cancel()
  textLayer?.cancel()
  textLayer = undefined
  const run = ++renderVersion
  const pdf = document
  const textContainer = textLayerElement.value
  if (!pdf || !canvas.value || !textContainer) return
  try {
    const page = await pdf.getPage(pageNo.value)
    if (run !== renderVersion || !canvas.value || !textLayerElement.value)
      return
    const viewport = page.getViewport({ scale: 1.5 })
    const target = canvas.value
    pageWidth.value = viewport.width
    pageHeight.value = viewport.height
    target.width = viewport.width
    target.height = viewport.height
    textContainer.replaceChildren()
    const pdfjs = await import('pdfjs-dist')
    if (run !== renderVersion) return
    pdfjs.setLayerDimensions(textContainer, viewport)
    textLayer = new pdfjs.TextLayer({
      textContentSource: page.streamTextContent(),
      container: textContainer,
      viewport,
    })
    renderTask = page.render({ canvas: target, viewport })
    await Promise.all([renderTask.promise, textLayer.render()])
  } catch (cause) {
    if (run === renderVersion)
      error.value = getApiErrorMessage(cause, t('statement.pdfFailed'))
  }
}
async function load() {
  clear()
  error.value = ''
  if (!props.fileId) return
  const run = version
  loading.value = true
  try {
    const blob = await fileApi.blob(props.fileId, 'assets')
    if (run !== version) return
    if (blob.type.split(';')[0].toLowerCase() !== 'application/pdf')
      throw new Error(t('statement.pdfOnly'))
    const pdfjs = await import('pdfjs-dist')
    if (run !== version) return
    const configuredCdn = import.meta.env.VITE_PDFJS_CDN_BASE_URL?.replace(
      /\/$/,
      '',
    )
    if (configuredCdn) {
      pdfjs.GlobalWorkerOptions.workerSrc = `${configuredCdn}/build/pdf.worker.min.mjs`
    } else {
      const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url')
      pdfjs.GlobalWorkerOptions.workerSrc = worker.default
    }
    url = createResourceUrl(blob)
    const assets = configuredCdn
      ? `${configuredCdn}/`
      : `${import.meta.env.BASE_URL}pdfjs/${pdfjs.version}/`
    task = pdfjs.getDocument({
      url,
      enableXfa: false,
      cMapUrl: `${assets}cmaps/`,
      cMapPacked: true,
      standardFontDataUrl: `${assets}standard_fonts/`,
      wasmUrl: `${assets}wasm/`,
    })
    const pdf = await task.promise
    if (run !== version) return
    document = pdf
    pageCount.value = pdf.numPages
    pageNo.value = 1
    await nextTick()
    await renderPage()
  } catch (cause) {
    if (run === version) {
      clear()
      error.value = getApiErrorMessage(cause, t('statement.pdfFailed'))
    }
  } finally {
    if (run === version || error.value) loading.value = false
  }
}
watch(() => props.fileId, load, { immediate: true })
watch(pageNo, renderPage)
watch(
  resourceGeneration,
  () => {
    clear()
    loading.value = false
    error.value = t('files.loginRequired')
  },
  { flush: 'sync' },
)
onBeforeUnmount(clear)
</script>
<template>
  <div class="statement-pdf">
    <p v-if="loading">
      {{ $t('common.loading') }}
    </p>
    <p
      v-if="error"
      role="alert"
    >
      {{ error }}
      <button
        type="button"
        @click="load"
      >
        {{ $t('common.retry') }}
      </button>
    </p>
    <div
      v-if="pageCount"
      class="inline-toolbar"
    >
      <button
        type="button"
        :disabled="pageNo <= 1"
        @click="pageNo--"
      >
        {{ $t('statement.previous') }}
      </button>
      <span>{{ pageNo }} / {{ pageCount }}</span>
      <button
        type="button"
        :disabled="pageNo >= pageCount"
        @click="pageNo++"
      >
        {{ $t('statement.next') }}
      </button>
    </div>
    <div class="pdf-page-scroll">
      <div
        v-if="pageCount"
        class="pdf-page"
        :style="{ width: `${pageWidth}px`, height: `${pageHeight}px` }"
      >
        <canvas
          ref="canvas"
          :aria-label="$t('statement.pdfPage', { page: pageNo })"
          role="img"
        />
        <div
          ref="textLayerElement"
          class="textLayer"
          :aria-label="$t('statement.pdfSelectableText')"
        />
      </div>
    </div>
  </div>
</template>
<style scoped>
canvas {
  position: absolute;
  inset: 0;
  display: block;
}
.statement-pdf {
  min-width: 0;
}
.pdf-page-scroll {
  max-width: 100%;
  margin: 1rem 0;
  overflow: auto;
}
.pdf-page {
  position: relative;
  margin: 0 auto;
  background: white;
  box-shadow: 0 8px 24px rgb(15 23 42 / 12%);
}
.textLayer {
  position: absolute;
  inset: 0;
  overflow: hidden;
  line-height: 1;
  text-align: initial;
  transform-origin: 0 0;
  forced-color-adjust: none;
  --min-font-size: 1;
  --text-scale-factor: calc(var(--total-scale-factor) * var(--min-font-size));
  --min-font-size-inv: calc(1 / var(--min-font-size));
}
.textLayer :deep(span),
.textLayer :deep(br) {
  position: absolute;
  color: transparent;
  white-space: pre;
  cursor: text;
  transform-origin: 0 0;
  user-select: text;
}
.textLayer :deep(> :not(.markedContent)),
.textLayer :deep(.markedContent span:not(.markedContent)) {
  --font-height: 0;
  --scale-x: 1;
  --rotate: 0deg;
  z-index: 1;
  font-size: calc(var(--text-scale-factor) * var(--font-height));
  transform: rotate(var(--rotate)) scaleX(var(--scale-x))
    scale(var(--min-font-size-inv));
}
.textLayer :deep(.markedContent) {
  display: contents;
}
.textLayer :deep(::selection) {
  color: transparent;
  background: rgb(37 99 235 / 28%);
}
</style>
