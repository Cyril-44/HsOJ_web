<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { NPopover } from 'naive-ui'
import { useI18n } from 'vue-i18n'
import { fileApi, isValidImportUrl } from './api'
import { uploadBatches } from './upload-queue'
import { createProblemFilesApi } from '../problem/problem-files-api'
import { editorSessionKey } from '../problem/editor-session'
import { inject } from 'vue'
import { IMPORT_MAX_BYTES } from './import-hosts'
import FileImportDomainLinks from './FileImportDomainLinks.vue'
import type { StoredFile } from './types'
import type { AttachmentScope } from '../../shared/files/attachment-scope'
import { notify } from '../../shared/notifications/notifications'
import { createIdempotencyKey, getApiErrorMessage } from '../../shared/api/http'

/**
 * 全站统一上传组件（唯一上传入口，所有页面上传都走这里）：
 * - 方式只有两种：直接上传（同源流式 multipart / 注入管线）与输入链接
 *   （后端 /personal/files/import 转存），文件站仅提供跳转链接；
 * - `target` 决定直传管线：
 *   · assets       → POST /personal/files/upload（category=assets，题图/附件）；
 *   · testdata     → POST /personal/files/upload（category=testdata，评测源码）；
 *   · problem-files→ POST /problems/{slug}/files（题目文件空间，返回
 *                    path + UUID；文件夹选择时保留相对路径）；
 *   · local        → 不上传，仅把所选文件回调给宿主（新建态本地读取）；
 * - 统一回调 `uploaded(record, via, source)`：record = { id(UUID),
 *   path?(文件空间相对位置), name? }，source 为原始 File（宿主需要
 *   本地内容/相对路径时使用）。
 */
export type UploadedFile = {
  id: string
  path?: string
  name?: string
  contentType?: string
}
function attachmentId(result: { fileId: string; reference: string }) {
  const referenceId = /^\/assets\/([0-9a-f-]{36})$/i.exec(result.reference)?.[1]
  const id = result.fileId
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))
    throw new Error('Attachment service returned an invalid file id')
  if (!referenceId || referenceId.toLowerCase() !== id.toLowerCase())
    throw new Error('Attachment service returned mismatched file references')
  return id
}
export type UploadTarget = 'assets' | 'testdata' | 'problem-files' | 'local'
export type UploadVia = 'direct' | 'link'
type UploadedStoredFile = Pick<StoredFile, 'id' | 'contentType'> & {
  name?: string
}
export type ProblemFilesUploadRequest =
  | {
      kind: 'files'
      files: Array<{ file: File; dir: string }>
      operationId: string
    }
  | {
      kind: 'link'
      url: string
      dir: string
      name: string
      operationId: string
    }

export type UnifiedUploadRequest =
  | {
      kind: 'files'
      files: File[]
      operationId: string
    }
  | {
      kind: 'link'
      urls: string[]
      operationId: string
    }

const editingSession = inject(editorSessionKey, null)
const problemFilesApi = editingSession
  ? createProblemFilesApi(editingSession)
  : null
const props = withDefaults(
  defineProps<{
    target?: UploadTarget
    /** Upload directly into a problem or contest attachment namespace. */
    attachmentScope?: AttachmentScope
    /** testdata / problem-files 目标所属题目。 */
    problemSlug?: string
    /** problem-files 目标的上传目录（''=根）。 */
    uploadDir?: string
    accept?: string
    /** 链接导入时提示后端的文件名/内容类型（直传以所选文件为准）。 */
    name?: string
    contentType?: string
    buttonLabel?: string
    compact?: boolean
    /** 允许一次选择多个文件；题目文件按批次上传。 */
    multiple?: boolean
    /** 允许选择文件夹（webkitdirectory，相对路径随 File 携带）。 */
    directory?: boolean
    /** Problem file manager handles accepted testdata writes in its background queue. */
    enqueueProblemFiles?: (request: ProblemFilesUploadRequest) => boolean
    /** Unified queued handler used across submissions and contest batch tests. */
    enqueueUpload?: (request: UnifiedUploadRequest) => boolean
    /** Use the compact Drive-style upload menu in the problem file manager. */
    problemUploadMenu?: boolean
    /** Use the unified floating upload popover menu outside problem files. */
    uploadMenu?: boolean
    /** Allow newline-separated import URLs in the popover link box. */
    allowMultipleLinks?: boolean
    /** Show directory picker inside the upload popover direct mode. */
    showFolderPicker?: boolean
    /** Disable opening the upload control. */
    disabled?: boolean
    /** Optional per-file byte limit enforced before enqueueing. */
    maxBytes?: number
  }>(),
  {
    target: 'assets',
    problemSlug: '',
    uploadDir: '',
    accept: '',
    name: '',
    contentType: '',
    buttonLabel: '',
    compact: false,
    multiple: false,
    directory: false,
    enqueueProblemFiles: undefined,
    enqueueUpload: undefined,
    problemUploadMenu: false,
    uploadMenu: false,
    allowMultipleLinks: false,
    showFolderPicker: undefined,
    disabled: false,
    maxBytes: undefined,
  },
)
const emit = defineEmits<{
  uploaded: [file: UploadedFile, via: UploadVia, source?: File]
  completed: [files: UploadedFile[]]
}>()
const { t } = useI18n()

type Method = 'direct' | 'link'
const method = ref<Method>('direct')
type UploadItem = {
  file: File
  state: 'pending' | 'uploading' | 'uploaded' | 'failed'
  error?: string
}
const queue = ref<UploadItem[]>([])
const uploadOperationId = ref(createIdempotencyKey())
let linkController: AbortController | undefined
const pickedFiles = computed(() =>
  queue.value
    .filter((item) => item.state !== 'uploaded')
    .map((item) => item.file),
)
const phase = ref<'idle' | 'uploading' | 'transfer'>('idle')
const progress = ref(0)
const url = ref('')
const busy = computed(() => phase.value !== 'idle')

/** 新建态只读取本地文件；已保存的目标支持链接导入。 */
const linkAvailable = computed(() => props.target !== 'local')
const useUploadMenu = computed(
  () => props.problemUploadMenu || props.uploadMenu,
)
const folderPickerVisible = computed(
  () => props.showFolderPicker ?? props.problemUploadMenu,
)
const parsedLinks = computed(() =>
  url.value
    .split(/\r?\n/)
    .map((item) => item.trim())
    .filter(Boolean),
)

const fileInput = ref<HTMLInputElement | null>(null)
const folderInput = ref<HTMLInputElement | null>(null)
const problemUploadRoot = ref<HTMLElement | null>(null)
const problemUploadButton = ref<HTMLButtonElement | null>(null)
const problemUploadPopover = ref<HTMLDivElement | null>(null)
const menuOpen = ref(false)
const menuMode = ref<Method | null>(null)
const uploadError = ref('')
const popoverStyle = ref<Record<string, string>>({})
let popoverPositionFrame = 0
let popoverResizeObserver: ResizeObserver | undefined

function positionProblemPopover() {
  const button = problemUploadButton.value
  const popover = problemUploadPopover.value
  if (!button || !popover?.matches(':popover-open')) return
  const anchor = button.getBoundingClientRect()
  const bounds = popover.getBoundingClientRect()
  const margin = 16
  const left = Math.max(
    margin,
    Math.min(anchor.left, window.innerWidth - bounds.width - margin),
  )
  const below = anchor.bottom + 6
  const top =
    below + bounds.height <= window.innerHeight - margin
      ? below
      : Math.max(margin, anchor.top - bounds.height - 6)
  popoverStyle.value = {
    left: `${left}px`,
    top: `${top}px`,
  }
}
function scheduleProblemPopoverPosition() {
  cancelAnimationFrame(popoverPositionFrame)
  popoverPositionFrame = requestAnimationFrame(positionProblemPopover)
}
function showProblemPopover() {
  void nextTick(() => {
    const popover = problemUploadPopover.value
    if (popover && !popover.matches(':popover-open')) popover.showPopover()
    window.addEventListener('resize', scheduleProblemPopoverPosition)
    window.addEventListener('scroll', scheduleProblemPopoverPosition, true)
    positionProblemPopover()
    popoverResizeObserver?.disconnect()
    if (popover && typeof ResizeObserver !== 'undefined') {
      popoverResizeObserver = new ResizeObserver(scheduleProblemPopoverPosition)
      popoverResizeObserver.observe(popover)
    }
  })
}
function hideProblemPopover() {
  popoverResizeObserver?.disconnect()
  popoverResizeObserver = undefined
  window.removeEventListener('resize', scheduleProblemPopoverPosition)
  window.removeEventListener('scroll', scheduleProblemPopoverPosition, true)
  popoverStyle.value = {}
}
function openPicker() {
  if (props.disabled) return
  if (useUploadMenu.value) {
    menuOpen.value = true
    menuMode.value = 'direct'
    method.value = 'direct'
    showProblemPopover()
    void nextTick(() => fileInput.value?.click())
    return
  }
  fileInput.value?.click()
}
function closeProblemMenu(event?: Event) {
  if (event instanceof KeyboardEvent && event.key !== 'Escape') return
  if (
    event instanceof PointerEvent &&
    problemUploadRoot.value?.contains(event.target as Node)
  )
    return
  menuOpen.value = false
  menuMode.value = null
  hideProblemPopover()
}
function toggleProblemMenu() {
  if (props.disabled) return
  if (menuOpen.value) {
    menuOpen.value = false
    menuMode.value = null
    hideProblemPopover()
  } else {
    menuOpen.value = true
    menuMode.value = null
    uploadError.value = ''
    showProblemPopover()
  }
}
onMounted(() => {
  window.addEventListener('pointerdown', closeProblemMenu, true)
  window.addEventListener('keydown', closeProblemMenu, true)
})
onBeforeUnmount(() => {
  linkController?.abort()
  window.removeEventListener('pointerdown', closeProblemMenu, true)
  window.removeEventListener('keydown', closeProblemMenu, true)
  window.removeEventListener('resize', scheduleProblemPopoverPosition)
  window.removeEventListener('scroll', scheduleProblemPopoverPosition, true)
  popoverResizeObserver?.disconnect()
  cancelAnimationFrame(popoverPositionFrame)
})
defineExpose({ openPicker })

function pick(event: Event) {
  uploadOperationId.value = createIdempotencyKey()
  uploadError.value = ''
  const input = event.target as HTMLInputElement
  const files = [...(input.files ?? [])]
  const selected = props.multiple ? files : files.slice(0, 1)
  queue.value = selected.map((file) => ({
    file,
    state: 'pending',
  }))
  input.value = ''
  if (props.compact && !useUploadMenu.value && selected.length) void submit()
}

function submitLink(event: KeyboardEvent) {
  if (event.isComposing || event.repeat || !url.value.trim()) return
  void submit()
}
function chooseMenuMode(next: Method) {
  uploadError.value = ''
  menuMode.value = next
  method.value = next
  queue.value = []
  url.value = ''
}

/** problem-files：相对路径来自 webkitRelativePath 或目标目录。 */
function relativeDir(file: File): string {
  const relative = (file as File & { webkitRelativePath?: string })
    .webkitRelativePath
  const relativeDir = relative?.includes('/')
    ? relative.slice(0, relative.lastIndexOf('/'))
    : ''
  return [props.uploadDir, relativeDir].filter(Boolean).join('/')
}

/** 单文件目标直传；题目文件由批量管线处理。 */
async function uploadOne(
  file: File,
  onProgress: (percent: number) => void,
): Promise<UploadedFile> {
  if (props.target === 'local') return { id: '', name: file.name }
  if (props.attachmentScope) {
    const attached = await fileApi.uploadAttachment(props.attachmentScope, file, onProgress)
    const id = attachmentId(attached)
    return {
      id,
      name: attached.file.name || file.name,
      contentType: attached.file.contentType || file.type,
    }
  }
  const stored: UploadedStoredFile = await fileApi.uploadMultipart(
    props.target === 'testdata'
      ? { category: 'testdata', problemSlug: props.problemSlug, file }
      : { category: 'assets', file },
    onProgress,
  )
  return {
    id: stored.id,
    name: stored.name || file.name,
    contentType: stored.contentType,
  }
}

async function transferLink(link: string): Promise<boolean> {
  phase.value = 'transfer'
  linkController?.abort()
  linkController = new AbortController()
  try {
    if (props.target === 'problem-files') {
      const [entry] = (
        await problemFilesApi!.importUrl(
          props.problemSlug,
          link,
          props.uploadDir,
          undefined,
          linkController.signal,
        )
      ).items
      notify(
        t('fileImport.imported', { id: entry.path ?? entry.id }),
        'success',
      )
      url.value = ''
      queue.value = []
      emit('uploaded', entry, 'link')
      emit('completed', [entry])
      return true
    }
    if (props.attachmentScope) {
      const attached = await fileApi.importAttachment(props.attachmentScope, {
        url: link, name: props.name, contentType: props.contentType,
      }, linkController.signal)
      const id = attachmentId(attached)
      const uploaded = {
        id,
        name: attached.file.name || props.name || id,
        contentType: attached.file.contentType || props.contentType,
      }
      notify(t('fileImport.imported', { id }), 'success')
      url.value = ''
      queue.value = []
      emit('uploaded', uploaded, 'link')
      emit('completed', [uploaded])
      return true
    }
    let stored: UploadedStoredFile
    if (props.target === 'testdata')
      stored = await fileApi.importFile({
        category: 'testdata',
        problemSlug: props.problemSlug,
        url: link,
        name: props.name,
        contentType: props.contentType,
      }, linkController.signal)
    else
      stored = await fileApi.importFile({
        category: 'assets',
        url: link,
        name: props.name,
        contentType: props.contentType,
      }, linkController.signal)
    notify(t('fileImport.imported', { id: stored.id }), 'success')
    url.value = ''
    queue.value = []
    const uploaded = {
      id: stored.id,
      name: stored.name,
      contentType: stored.contentType,
    }
    emit('uploaded', uploaded, 'link')
    emit('completed', [uploaded])
    return true
  } catch (error) {
    if (linkController.signal.aborted) return false
    notify(getApiErrorMessage(error), 'error')
    return false
  } finally {
    phase.value = 'idle'
    progress.value = 0
  }
}

async function submit() {
  if (busy.value || props.disabled) return
  if (method.value === 'link') {
    const links = props.allowMultipleLinks
      ? parsedLinks.value
      : url.value.trim()
        ? [url.value.trim()]
        : []
    if (
      !links.length ||
      links.some((item) => !isValidImportUrl(item)) ||
      (props.allowMultipleLinks && links.length > 32)
    ) {
      uploadError.value = t('fileImport.invalidUrl')
      notify(t('fileImport.invalidUrl'), 'error')
      return
    }
    if (props.enqueueUpload) {
      const accepted = props.enqueueUpload({
        kind: 'link',
        urls: links,
        operationId: uploadOperationId.value,
      })
      if (!accepted) return
      url.value = ''
      uploadOperationId.value = createIdempotencyKey()
      if (useUploadMenu.value) closeProblemMenu()
      return
    }
    const link = links[0]!
    if (props.target === 'problem-files' && props.enqueueProblemFiles) {
      const accepted = props.enqueueProblemFiles({
        kind: 'link',
        url: link,
        dir: props.uploadDir,
        name: props.name,
        operationId: uploadOperationId.value,
      })
      if (!accepted) return
      url.value = ''
      uploadOperationId.value = createIdempotencyKey()
      if (useUploadMenu.value) closeProblemMenu()
      return
    }
    await transferLink(link)
    return
  }
  const pending = queue.value.filter((item) => item.state !== 'uploaded')
  const selection = props.multiple ? pending : pending.slice(0, 1)
  if (selection.length === 0) return
  const sizeLimit =
    props.maxBytes ?? (props.target !== 'local' ? IMPORT_MAX_BYTES : 0)
  if (sizeLimit > 0 && selection.some((item) => item.file.size > sizeLimit)) {
    const message =
      props.maxBytes !== undefined
        ? t('fileImport.tooLargeLimit', {
            size: Math.max(1, Math.round(sizeLimit / 1048576)),
          })
        : t('fileImport.tooLarge')
    uploadError.value = message
    notify(message, 'error')
    return
  }
  if (props.enqueueUpload) {
    const accepted = props.enqueueUpload({
      kind: 'files',
      files: selection.map((item) => item.file),
      operationId: uploadOperationId.value,
    })
    if (!accepted) return
    queue.value = []
    uploadOperationId.value = createIdempotencyKey()
    if (useUploadMenu.value) closeProblemMenu()
    return
  }
  if (props.target === 'problem-files' && props.enqueueProblemFiles) {
    const accepted = props.enqueueProblemFiles({
      kind: 'files',
      files: selection.map((item) => ({
        file: item.file,
        dir: relativeDir(item.file),
      })),
      operationId: uploadOperationId.value,
    })
    if (!accepted) return
    queue.value = []
    uploadOperationId.value = createIdempotencyKey()
    if (useUploadMenu.value) closeProblemMenu()
    return
  }
  phase.value = 'uploading'
  progress.value = 0
  const uploaded: UploadedFile[] = []
  const complete = (item: UploadItem, record: UploadedFile) => {
    item.state = 'uploaded'
    item.error = undefined
    uploaded.push(record)
    emit('uploaded', record, 'direct', item.file)
  }
  const operationId = uploadOperationId.value
  let completedCount = 0
  try {
    const batches =
      props.target === 'problem-files'
        ? uploadBatches(selection, (item) => item.file)
        : selection.map((item) => [item])
    for (const batch of batches) {
      for (const item of batch) {
        item.state = 'uploading'
        item.error = undefined
      }
      const share = (p: number) => {
        progress.value = Math.round(
          (completedCount * 100 + batch.length * p) / selection.length,
        )
      }
      try {
        if (props.target === 'problem-files') {
          const entries = await problemFilesApi!.upload(
            props.problemSlug,
            batch.map((item) => ({
              file: item.file,
              dir: relativeDir(item.file),
            })),
            share,
            operationId,
          )
          if (entries.length !== batch.length)
            throw new Error(t('files.unexpectedResponse'))
          entries.forEach((entry, index) => complete(batch[index]!, entry))
        } else {
          const item = batch[0]!
          complete(item, await uploadOne(item.file, share))
        }
        completedCount += batch.length
      } catch (error) {
        for (const item of batch)
          if (item.state !== 'uploaded') {
            item.state = 'failed'
            item.error = getApiErrorMessage(error)
          }
        throw error
      }
    }
    if (props.target !== 'local')
      notify(
        t('fileImport.uploadedCount', { count: uploaded.length }),
        'success',
      )
  } catch (error) {
    notify(getApiErrorMessage(error), 'error')
  } finally {
    phase.value = 'idle'
    progress.value = 0
    if (props.compact && !useUploadMenu.value) queue.value = []
    if (uploaded.length) emit('completed', uploaded)
  }
}
</script>

<template>
  <div
    v-if="useUploadMenu"
    ref="problemUploadRoot"
    class="problem-upload-control"
  >
    <button
      type="button"
      ref="problemUploadButton"
      class="secondary problem-upload-button"
      :disabled="disabled || undefined"
      :aria-expanded="menuOpen"
      @click="toggleProblemMenu"
    >
      {{ buttonLabel || t('fileImport.submitHost') }}
      <span aria-hidden="true">⌄</span>
    </button>
    <div
      v-if="menuOpen"
      ref="problemUploadPopover"
      @toggle="scheduleProblemPopoverPosition"
      popover="manual"
      class="problem-upload-popover"
      :style="popoverStyle"
      role="dialog"
      :aria-label="buttonLabel || t('fileImport.submitHost')"
    >
      <div v-if="!menuMode" class="problem-upload-options">
        <button type="button" @click="chooseMenuMode('direct')">
          <strong>{{ t('drive.uploadModes.direct') }}</strong
          ><small>{{ t('drive.uploadModes.directHint') }}</small>
        </button>
        <button type="button" @click="chooseMenuMode('link')">
          <strong>{{ t('drive.uploadModes.link') }}</strong
          ><small>{{ t('drive.uploadModes.linkHint') }}</small>
        </button>
      </div>
      <div v-else class="problem-upload-form">
        <div class="problem-upload-heading">
          <strong>{{ t(`drive.uploadModes.${menuMode}`) }}</strong
          ><button type="button" class="small-button" @click="menuMode = null">
            {{ t('common.back') }}
          </button>
        </div>
        <template v-if="menuMode === 'direct'">
          <input
            ref="fileInput"
            type="file"
            class="sr-only"
            :accept="accept"
            :multiple="multiple || undefined"
            :disabled="busy"
            @change="pick"
          />
          <input
            v-if="folderPickerVisible"
            ref="folderInput"
            type="file"
            class="sr-only"
            multiple
            webkitdirectory
            directory
            :disabled="busy || disabled"
            @change="pick"
          />
          <div class="problem-upload-pickers">
            <button
              type="button"
              class="secondary"
              :disabled="busy || disabled"
              @click="fileInput?.click()"
            >
              {{ t('drive.uploadModes.chooseFiles') }}</button
            ><button
              v-if="folderPickerVisible"
              type="button"
              class="secondary"
              :disabled="busy || disabled"
              @click="folderInput?.click()"
            >
              {{ t('drive.uploadModes.chooseFolder') }}
            </button>
          </div>
          <ul v-if="queue.length" class="problem-upload-queue">
            <li v-for="(item, index) in queue" :key="index">
              <span :title="item.file.webkitRelativePath || item.file.name">{{
                item.file.webkitRelativePath || item.file.name
              }}</span
              ><small>{{ (item.file.size / 1024).toFixed(1) }} KiB</small
              ><button
                type="button"
                :aria-label="
                  t('fileImport.removeFile', { name: item.file.name })
                "
                :disabled="busy"
                @click="queue.splice(index, 1)"
              >
                ×
              </button>
            </li>
          </ul>
        </template>
        <template v-else>
          <label class="problem-upload-link-label"
            >{{ t('drive.uploadModes.linkLabel')
            }}<textarea
              v-model="url"
              :rows="allowMultipleLinks ? 4 : 2"
              :placeholder="
                allowMultipleLinks
                  ? t('fileImport.multiLinkPlaceholder')
                  : t('drive.uploadModes.linkPlaceholder')
              "
              :disabled="busy || disabled"
              @input="uploadError = ''"
            />
          </label>
          <div class="problem-upload-guidance">
            <span>{{ t('drive.uploadModes.hostGuidance') }}</span
            ><FileImportDomainLinks />
          </div>
        </template>
        <p v-if="uploadError" class="problem-upload-error" role="alert">
          {{ uploadError }}
        </p>
        <div class="problem-upload-submit">
          <button
            type="button"
            class="primary"
            :disabled="
              busy ||
              (menuMode === 'direct' && queue.length === 0) ||
              (menuMode === 'link' && !url.trim())
            "
            @click="submit"
          >
            {{ t('common.submit') }}</button
          ><button type="button" class="secondary" @click="closeProblemMenu()">
            {{ t('common.cancel') }}
          </button>
        </div>
      </div>
    </div>
  </div>
  <div
    v-else
    class="upload-field"
    :class="{ 'upload-field--compact': compact }"
  >
    <div class="upload-row">
      <select
        v-model="method"
        class="upload-method"
        :aria-label="t('fileImport.providerLabel')"
        :disabled="busy || disabled"
      >
        <option value="direct">
          {{ t('fileImport.providerDirect') }}
        </option>
        <option v-if="linkAvailable" value="link">
          {{ t('fileImport.providerLink') }}
        </option>
      </select>
      <template v-if="method === 'direct'">
        <button
          type="button"
          class="upload-pick"
          :title="compact && buttonLabel ? buttonLabel : t('fileImport.pickFile')"
          :aria-label="compact && buttonLabel ? buttonLabel : t('fileImport.pickFile')"
          :disabled="busy || disabled"
          @click="openPicker"
        >
          <span
            v-if="phase === 'uploading'"
            aria-hidden="true"
          >{{ progress }}%</span>
          <svg
            v-else
            width="15"
            height="15"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="m21 11-8.5 8.5a6 6 0 0 1-8.5-8.5L12 3a4 4 0 0 1 5.66 5.66l-8 8a2 2 0 0 1-2.83-2.83L14 6.66" />
          </svg>
        </button>
        <input
          ref="fileInput"
          type="file"
          class="sr-only"
          :accept="accept"
          :multiple="multiple || undefined"
          :webkitdirectory="directory || undefined"
          :disabled="busy || disabled"
          @change="pick"
        />
      </template>
      <template v-else>
        <NPopover
          trigger="hover"
          placement="bottom-start"
          display-directive="show"
          :show-arrow="false"
          :delay="120"
          :disabled="busy || disabled"
        >
          <template #trigger>
            <input
              v-model="url"
              type="text"
              inputmode="url"
              class="upload-url"
              :placeholder="t('fileImport.placeholder')"
              :aria-label="t('fileImport.providerLink')"
              :disabled="busy || disabled"
              autocomplete="off"
              spellcheck="false"
              @keydown.enter.stop.prevent="submitLink"
            />
          </template>
          <FileImportDomainLinks class="upload-domain-popover" feedback />
        </NPopover>
        <button
          type="button"
          class="upload-link-action"
          :title="t('fileImport.submitHost')"
          :aria-label="t('fileImport.submitHost')"
          :disabled="busy || disabled || !url.trim()"
          @click="submit"
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path v-if="busy" class="upload-spinner" d="M21 12a9 9 0 1 1-9-9" />
            <path v-else d="M12 17V3m-6 6 6-6 6 6M4 16v4h16v-4" />
          </svg>
        </button>
      </template>
      <button
        v-if="!compact && method === 'direct'"
        type="button"
        class="secondary upload-submit"
        :disabled="busy || disabled || !pickedFiles.length"
        @click="submit"
      >
        {{ buttonLabel || t('fileImport.submitHost') }}
      </button>
    </div>
    <ul
      v-if="!compact && method === 'direct' && queue.length"
      class="upload-queue"
      :aria-label="t('fileImport.pendingFiles')"
    >
      <li v-for="(item, index) in queue" :key="index" :data-state="item.state">
        <span
          class="upload-queue-name"
          :title="item.file.webkitRelativePath || item.file.name"
        >
          {{ item.file.webkitRelativePath || item.file.name }}
        </span>
        <span class="muted"
          >{{
            (item.file.size / 1024).toLocaleString(undefined, {
              maximumFractionDigits: 1,
            })
          }}
          KiB</span
        >
        <span class="upload-queue-state" :title="item.error">{{
          t(`fileImport.state.${item.state}`)
        }}</span>
        <button
          type="button"
          class="upload-remove"
          :disabled="busy"
          :aria-label="t('fileImport.removeFile', { name: item.file.name })"
          @click="queue.splice(index, 1)"
        >
          ×
        </button>
        <span v-if="item.error" class="upload-queue-error">{{
          item.error
        }}</span>
      </li>
    </ul>
    <progress
      v-if="!compact && phase === 'uploading' && progress > 0"
      max="100"
      :value="progress"
      aria-label="upload progress"
    >
      {{ progress }}%
    </progress>
  </div>
</template>

<style scoped>
.upload-queue {
  list-style: none;
  margin: 0;
  padding: 0;
  max-height: 220px;
  overflow: auto;
  font-size: 12px;
}
.upload-queue li {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto auto;
  align-items: center;
  gap: 4px 10px;
  padding: 4px 0;
  border-bottom: 1px solid var(--border);
}
.upload-queue-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.upload-remove {
  padding: 0 5px;
  background: transparent;
  color: inherit;
  border: 0;
  cursor: pointer;
}
.upload-queue-error {
  grid-column: 1 / -1;
  color: var(--danger, #e45b69);
}
.upload-queue [data-state='failed'] .upload-queue-state {
  color: var(--danger, #e45b69);
}
.upload-queue [data-state='uploaded'] .upload-queue-state {
  color: var(--primary);
}

.upload-field {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}
.upload-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.upload-field--compact .upload-row {
  width: fit-content;
  max-width: 100%;
  flex-wrap: nowrap;
  gap: 0;
  border: 1px solid color-mix(in srgb, var(--primary) 35%, transparent);
  border-radius: 4px;
  background: var(--primary-soft);
}
.upload-field--compact
  .upload-row
  > :is(button, select, input:not([type='file'])) {
  height: 28px;
  min-height: 28px;
  min-width: 0;
  margin: 0;
  padding: 4px 8px;
  border: none;
  border-inline-end: 1px solid
    color-mix(in srgb, var(--primary) 25%, transparent);
  border-radius: 0;
  background: transparent;
  color: var(--primary);
  box-shadow: none;
  font-size: 12px;
  line-height: 18px;
}
.upload-field--compact .upload-row > button {
  border-inline-end: none;
}
.upload-field--compact .upload-row > :is(button, select):hover:not(:disabled) {
  background: color-mix(in srgb, var(--primary) 15%, transparent);
  box-shadow: none;
}
.upload-field--compact .upload-row > :is(button, select, input):focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: -2px;
}
.upload-field--compact .upload-row > :disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.upload-field--compact .upload-row > .upload-url {
  width: 18rem;
  min-width: 0;
  color: var(--text);
  background: var(--surface);
}
.upload-field--compact .upload-method {
  flex: none;
}
.upload-link-action,
.upload-pick {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 44px;
  padding: 4px 10px;
  border: 1px solid var(--border);
  border-radius: var(--button-radius);
  background: transparent;
  color: inherit;
  cursor: pointer;
  font-size: 13px;
}
.upload-pick:hover:not(:disabled) {
  background: var(--surface-muted, #8881);
}
.upload-method {
  width: auto;
}
.upload-domain-popover {
  max-width: min(320px, calc(100vw - 56px));
  max-height: min(240px, 40vh);
  overflow: auto;
  font-size: 13px;
}
.upload-domain-popover :deep(a) {
  color: var(--primary);
  overflow-wrap: anywhere;
  text-decoration: none;
}
.upload-domain-popover :deep(a:hover) {
  text-decoration: underline;
}
.upload-url {
  flex: 1 1 auto;
  min-width: 0;
}
.upload-spinner {
  transform-origin: center;
  animation: upload-spin 0.8s linear infinite;
}
@keyframes upload-spin {
  to { transform: rotate(360deg); }
}
progress {
  width: 100%;
}
.problem-upload-control {
  position: relative;
  flex: none;
}
.problem-upload-button {
  min-height: 28px;
  padding: 4px 10px;
  font-size: 12px;
}
.problem-upload-popover {
  position: fixed;
  inset: auto;
  margin: 0;
  width: min(340px, calc(100vw - 32px));
  max-height: min(70dvh, 420px);
  overflow: auto;
  padding: 8px;
  border: 1px solid var(--border);
  border-radius: 8px;
  color: var(--text);
  background: var(--surface-raised, var(--surface));
  box-shadow: var(--shadow, 0 8px 24px #0003);
}
.problem-upload-options,
.problem-upload-form {
  display: grid;
  gap: 8px;
}
.problem-upload-options button {
  display: grid;
  gap: 3px;
  padding: 8px;
  border: 0;
  border-radius: 6px;
  color: var(--text);
  background: transparent;
  text-align: left;
  cursor: pointer;
}
.problem-upload-options button:hover,
.problem-upload-options button:focus-visible {
  background: var(--surface-muted);
}
.problem-upload-options small {
  color: var(--text-muted);
}
.problem-upload-heading,
.problem-upload-pickers,
.problem-upload-submit {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
.problem-upload-heading {
  border-bottom: 1px solid var(--border);
  padding-bottom: 6px;
}
.problem-upload-pickers button,
.problem-upload-submit button {
  padding: 5px 8px;
  font-size: 12px;
}
.problem-upload-queue {
  list-style: none;
  margin: 0;
  padding: 0;
  max-height: 140px;
  overflow: auto;
  font-size: 12px;
}
.problem-upload-queue li {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto;
  align-items: center;
  gap: 6px;
  padding: 4px 0;
}
.problem-upload-queue li > span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.problem-upload-queue button {
  border: 0;
  background: transparent;
  color: inherit;
  cursor: pointer;
}
.problem-upload-link-label {
  display: grid;
  gap: 5px;
}
.problem-upload-link-label textarea {
  width: 100%;
  min-width: 0;
  resize: vertical;
}
.problem-upload-guidance {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px 9px;
  color: var(--text-muted);
  font-size: 12px;
}
.problem-upload-guidance a {
  color: var(--primary);
}
.problem-upload-error {
  margin: 0;
  color: var(--danger, #e45b69);
  font-size: 12px;
}
.problem-upload-submit {
  justify-content: flex-end;
}
</style>
