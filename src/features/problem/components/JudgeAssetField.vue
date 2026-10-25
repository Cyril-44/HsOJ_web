<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { JudgeAsset } from '../judge-config'
import CodeEditor from '../../../shared/components/CodeEditor.vue'
import FileUploadField from '../../file/FileUploadField.vue'
import { fileApi } from '../../file/api'
import { notify } from '../../../shared/notifications/notifications'
import { getApiErrorMessage } from '../../../shared/api/http'
const model = defineModel<JudgeAsset>({ required: true })
let mounted = true
let loadVersion = 0
const props = defineProps<{ label: string; slug?: string }>()
const emit = defineEmits<{ busy: [value: boolean] }>()
const { t } = useI18n()
const plain = ref(
  localStorage.getItem('oj.submission.disableAdvancedEditor') === 'true',
)
/** 文件引用的内容回读：model 仍是 {fileId}，编辑器展示下载到的源码。 */
const fileText = ref('')
/** 资产以文件引用进入（或上传成文件）：编辑后需要回存为新文件。 */
const originIsFile = ref(false)
const loadedFileId = ref('')
const loadingFile = ref(false)
const loadError = ref('')
const isFile = computed(
  () => typeof model.value.fileId === 'string' && model.value.fileId !== '',
)
async function loadFile(id: string) {
  const version = ++loadVersion
  loadingFile.value = true
  loadError.value = ''
  try {
    const blob = await fileApi.blob(id)
    const text = new TextDecoder('utf-8', { fatal: true }).decode(await blob.arrayBuffer())
    if (!mounted || version !== loadVersion || model.value.fileId !== id) return
    fileText.value = text
    loadedFileId.value = id
  } catch (error) {
    if (!mounted || version !== loadVersion || model.value.fileId !== id) return
    fileText.value = ''
    loadError.value =
      error instanceof TypeError
        ? t('judgeConfig.binaryFile')
        : getApiErrorMessage(error)
  } finally {
    if (mounted && version === loadVersion) loadingFile.value = false
  }
}
watch(
  () => model.value.fileId,
  (id) => {
    if (typeof id !== 'string' || id === '') {
      fileText.value = ''
      loadedFileId.value = ''
      loadError.value = ''
      loadVersion++
      loadingFile.value = false
      return
    }
    originIsFile.value = true
    if (id !== loadedFileId.value) void loadFile(id)
  },
  { immediate: true },
)
/** 展示文本：内联资产取自身，文件引用取下载内容。 */
const text = computed({
  get: () => model.value.text ?? fileText.value,
  set: (value: string) => {
    model.value = { text: value }
    if (originIsFile.value) {
      writebackFailures = 0
      scheduleWriteback()
    }
  },
})
/**
 * 回存：文件引用资产被编辑后，静默重新上传为新文件并更新引用（用户
 * 看到的始终是内联编辑器，UUID 不再出现）。失败保留 {text} 不丢内容。
 */
let writebackTimer: ReturnType<typeof setTimeout> | undefined
let writingBack = false
/** 连续失败上限：避免失败风暴循环重试；下次用户编辑会重新调度。 */
let writebackFailures = 0
function scheduleWriteback() {
  if (!props.slug || writingBack || writebackFailures >= 3) return
  clearTimeout(writebackTimer)
  writebackTimer = setTimeout(() => void writeback(), 1500)
}
/** 回存文件名：label 可能是本地化文案（“源码前置片段”）或文件名，归一为
 * ASCII 安全名；本就是 checker.cpp 这类名字则原样保留。 */
function writebackFileName() {
  const base = props.label.replace(/[^A-Za-z0-9_.-]+/g, '-').replace(/^-+|-+$/g, '')
  if (!base || base === '.' ) return 'snippet.txt'
  return /\.[A-Za-z0-9]+$/.test(base) ? base : `${base}.txt`
}
async function writeback() {
  const value = model.value.text
  if (!props.slug || writingBack || value === undefined) return
  writingBack = true
  emit('busy', true)
  try {
    const result = await fileApi.uploadMultipart({
      file: new File([value], writebackFileName(), {
        type: 'text/x-c++src',
      }),
      category: 'testdata',
      problemSlug: props.slug,
    })
    writebackFailures = 0
    if (!mounted || model.value.text !== value) return
    fileText.value = value
    loadedFileId.value = result.id
    model.value = { fileId: result.id }
  } catch (error) {
    if (!mounted) return
    writebackFailures++
    notify(getApiErrorMessage(error), 'error')
  } finally {
    writingBack = false
    if (mounted) emit('busy', false)
    // 回存期间又有编辑（或本次失败）→ 内容仍是 {text}，补一轮回存。
    if (mounted && model.value.text !== undefined && props.slug) scheduleWriteback()
  }
}
onBeforeUnmount(() => {
  if (writingBack) emit('busy', false)
  mounted = false
  loadVersion++
  clearTimeout(writebackTimer)
})

/** 统一上传控件回调：testdata 目标返回 fileId（本地内容直接回填编辑器）；
 * local 目标（新建态）只取本地内容为内联文本。 */
function onUploaded(
  entry: { id: string; name?: string },
  via: 'direct' | 'link',
  source?: File,
) {
  void via
  if (!source) return
  source
    .arrayBuffer()
    .then((buffer) => new TextDecoder('utf-8', { fatal: false }).decode(buffer))
    .then((text) => {
      if (!mounted) return
      if (entry.id) {
        model.value = { fileId: entry.id }
        fileText.value = text
        loadError.value = ''
        loadedFileId.value = entry.id
      } else {
        model.value = { text }
      }
    })
    .catch(() => undefined)
}
</script>
<template>
  <div class="judge-asset">
    <div class="inline-toolbar">
      <strong>{{ label }}</strong><span
        v-if="isFile"
        class="muted file-badge"
        :title="$t('judgeConfig.fileBadgeHint')"
      >{{ $t('judgeConfig.file') }}</span>
    </div>
    <label class="checkbox-label"><input
      v-model="plain"
      type="checkbox"
    >{{
      $t('problemSubmit.disableAdvancedEditor')
    }}</label>
    <p
      v-if="loadingFile"
      class="muted"
    >
      {{ $t('judgeConfig.loadingFile') }}
    </p>
    <p
      v-else-if="loadError"
      class="muted"
    >
      {{ loadError }}
      <button
        type="button"
        class="secondary"
        @click="loadFile(model.fileId!)"
      >
        {{ $t('common.retry') }}
      </button>
    </p>
    <textarea
      v-if="plain"
      v-model="text"
      rows="8"
      class="mono"
      spellcheck="false"
      :aria-label="label"
    />
    <CodeEditor
      v-else
      v-model="text"
      language="cpp"
    />
    <FileUploadField
      :target="slug ? 'testdata' : 'local'"
      :problem-slug="slug"
      accept=".cpp,.cc,.cxx,.h,.hpp,.txt"
      :button-label="$t('judgeConfig.upload', { name: label })"
      @uploaded="onUploaded"
    />
    <small
      v-if="!slug"
      class="muted"
    >{{
      $t('judgeConfig.createFileHint')
    }}</small>
  </div>
</template>
<style scoped>
.judge-asset {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}
.inline-toolbar {
  justify-content: space-between;
}
.file-badge {
  border: 1px solid currentColor;
  border-radius: 4px;
  padding: 0 6px;
  font-size: 12px;
}
textarea {
  white-space: pre;
  overflow: auto;
}
</style>
