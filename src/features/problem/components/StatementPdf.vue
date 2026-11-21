<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { fileApi } from '../../file/api'
import {
  createResourceUrl,
  releaseResourceUrl,
  resourceGeneration,
} from '../../../shared/files/resources'
import { getApiErrorMessage } from '../../../shared/api/http'
import { cdnProvider, getAssetCdn } from '../../../shared/assets/cdn'
import type { AttachmentScope } from '../../../shared/files/attachment-scope'

const props = defineProps<{
  fileId: string
  attachmentScope?: AttachmentScope
}>()
const { t } = useI18n()
const frame = ref<HTMLIFrameElement>()
const url = ref(''),
  loading = ref(false),
  error = ref('')
const viewerUrl = computed(() => {
  const query = new URLSearchParams({ file: '' })
  const cdn = getAssetCdn()
  if (cdn) query.set('cdn', cdn)
  return `${import.meta.env.BASE_URL}pdfjs/6.3.289/web/viewer.html?${query}`
})
let generation = 0
type ViewerWindow = Window & {
  PDFViewerApplicationOptions: { set(name: string, value: unknown): void }
  hsojPdfWorker?: string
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
  if (source.hsojPdfWorker) options.set('workerSrc', source.hsojPdfWorker)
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
function handleViewerError(event: Event) {
  const source = (event as CustomEvent<{ source: ViewerWindow }>).detail?.source
  if (!source || source !== frame.value?.contentWindow) return
  generation++
  void source.PDFViewerApplication?.close().catch(() => {})
  if (url.value) releaseResourceUrl(url.value)
  url.value = ''
  error.value = t('statement.pdfFailed')
  loading.value = false
}
document.addEventListener('hsojpdferror', handleViewerError)
async function load() {
  clear()
  error.value = ''
  loading.value = false
  if (!props.fileId) return
  const run = generation
  loading.value = true
  try {
    const blob = props.attachmentScope
      ? await fileApi.attachmentBlob(props.fileId, props.attachmentScope)
      : await fileApi.blob(props.fileId, 'assets')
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
watch(() => [props.fileId, props.attachmentScope], load, { immediate: true })
watch(cdnProvider, () => {
  // The selected provider is read by the vendored viewer during bootstrap.
  // Reloading also releases the previous authenticated Blob URL.
  void load()
})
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
  document.removeEventListener('hsojpdferror', handleViewerError)
  clear()
})
</script>
<template>
  <div class="statement-pdf">
    <p v-if="loading">
      {{ $t('common.loading') }}
    </p>
    <p v-if="error" role="alert">
      {{ error }}
      <button type="button" @click="load">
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
