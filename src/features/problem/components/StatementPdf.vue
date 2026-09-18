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

const props = defineProps<{ fileId: string }>()
const { t } = useI18n()
const frame = ref<HTMLIFrameElement>()
const url = ref(''),
  loading = ref(false),
  error = ref('')
const viewerUrl = `${import.meta.env.BASE_URL}pdfjs/6.3.289/web/viewer.html?file=`
let generation = 0
type ViewerWindow = Window & {
  PDFViewerApplicationOptions: { set(name: string, value: unknown): void }
  PDFViewerApplication: {
    initializedPromise: Promise<void>
    open(options: { url: string }): Promise<void>
    close(): Promise<void>
  }
}
function clear() {
  generation++
  const viewer = frame.value?.contentWindow as ViewerWindow | null
  void viewer?.PDFViewerApplication?.close().catch(() => {})
  if (url.value) releaseResourceUrl(url.value)
  url.value = ''
}
// Configure the official viewer before initialization and before opening a PDF.
function initialize(event: Event) {
  const source = (event as CustomEvent<{ source: ViewerWindow }>).detail.source
  if (source !== frame.value?.contentWindow) return
  const run = generation
  const options = source.PDFViewerApplicationOptions
  options.set('disablePreferences', true)
  options.set('enableScripting', false)
  options.set('enableXfa', false)
  options.set('isEvalSupported', false)
  options.set('annotationEditorMode', -1)
  const cdn = import.meta.env.VITE_PDFJS_CDN_BASE_URL?.replace(/\/+$/, '')
  if (cdn) {
    options.set('workerSrc', `${cdn}/build/pdf.worker.min.mjs`)
    options.set('cMapUrl', `${cdn}/cmaps/`)
    options.set('standardFontDataUrl', `${cdn}/standard_fonts/`)
    options.set('wasmUrl', `${cdn}/wasm/`)
    options.set('iccUrl', `${cdn}/iccs/`)
  }
  void (async () => {
    try {
      await source.PDFViewerApplication.initializedPromise
      if (run !== generation) return
      await source.PDFViewerApplication.open({ url: url.value })
    } catch (cause) {
      if (run === generation)
        error.value = getApiErrorMessage(cause, t('statement.pdfFailed'))
    } finally {
      if (run === generation) loading.value = false
    }
  })()
}
document.addEventListener('webviewerloaded', initialize)
async function load() {
  clear()
  error.value = ''
  loading.value = false
  if (!props.fileId) return
  const run = generation
  loading.value = true
  try {
    const blob = await fileApi.blob(props.fileId, 'assets')
    if (run !== generation) return
    if (blob.type.split(';')[0].toLowerCase() !== 'application/pdf')
      throw new Error(t('statement.pdfOnly'))
    url.value = createResourceUrl(blob)
  } catch (cause) {
    if (run === generation) {
      error.value = getApiErrorMessage(cause, t('statement.pdfFailed'))
      loading.value = false
    }
  }
}
watch(() => props.fileId, load, { immediate: true })
watch(
  resourceGeneration,
  () => {
    clear()
    loading.value = false
    error.value = t('files.loginRequired')
  },
  { flush: 'sync' },
)
onBeforeUnmount(() => {
  document.removeEventListener('webviewerloaded', initialize)
  clear()
})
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
    <iframe
      v-if="url"
      :key="url"
      ref="frame"
      :src="viewerUrl"
      :title="$t('statement.modes.pdf')"
      class="pdf-viewer"
    />
  </div>
</template>
<style scoped>
.statement-pdf {
  min-width: 0;
}
.pdf-viewer {
  display: block;
  width: 100%;
  height: clamp(480px, 80vh, 1000px);
  border: 1px solid var(--border);
  border-radius: 4px;
}
</style>
