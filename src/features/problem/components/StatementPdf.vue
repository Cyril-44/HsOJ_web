<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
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
} from 'pdfjs-dist'
const props = defineProps<{ fileId: string }>()
const { t } = useI18n()
const canvas = ref<HTMLCanvasElement>()
const pageNo = ref(1)
const pageCount = ref(0)
const loading = ref(false)
const error = ref('')
let version = 0
let url = ''
let task: PDFDocumentLoadingTask | undefined
let document: PDFDocumentProxy | undefined
let renderTask: RenderTask | undefined
let renderVersion = 0
function clear() {
  version++
  renderVersion++
  renderTask?.cancel()
  renderTask = undefined
  void task?.destroy()
  task = undefined
  document = undefined
  if (url) releaseResourceUrl(url)
  url = ''
  pageCount.value = 0
  if (canvas.value) canvas.value.width = 0
}
async function renderPage() {
  renderTask?.cancel()
  const run = ++renderVersion
  const pdf = document
  if (!pdf || !canvas.value) return
  try {
    const page = await pdf.getPage(pageNo.value)
    if (run !== renderVersion || !canvas.value) return
    const viewport = page.getViewport({ scale: 1.5 })
    const target = canvas.value
    target.width = viewport.width
    target.height = viewport.height
    renderTask = page.render({ canvas: target, viewport })
    await renderTask.promise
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
    const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url')
    if (run !== version) return
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default
    url = createResourceUrl(blob)
    const assets = `${import.meta.env.BASE_URL}pdfjs/${pdfjs.version}`
    task = pdfjs.getDocument({
      url,
      enableXfa: false,
      cMapUrl: `${assets}/cmaps/`,
      cMapPacked: true,
      standardFontDataUrl: `${assets}/standard_fonts/`,
      wasmUrl: `${assets}/wasm/`,
    })
    const pdf = await task.promise
    if (run !== version) return
    document = pdf
    pageCount.value = pdf.numPages
    pageNo.value = 1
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
    <canvas
      ref="canvas"
      :aria-label="$t('statement.pdfPage', { page: pageNo })"
      role="img"
    />
  </div>
</template>
<style scoped>
canvas {
  display: block;
  max-width: 100%;
  height: auto;
  margin: 1rem auto;
}
.statement-pdf {
  min-width: 0;
}
</style>
