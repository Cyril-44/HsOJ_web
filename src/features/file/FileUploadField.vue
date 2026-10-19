<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { fileApi, isValidImportUrl } from './api'
import { problemFilesApi } from '../problem/problem-files-api'
import { IMPORT_MAX_BYTES, importHosts } from './import-hosts'
import type { StoredFile } from './types'
import { notify } from '../../shared/notifications/notifications'
import { getApiErrorMessage } from '../../shared/api/http'

/**
 * 全站统一上传组件（唯一上传入口，所有页面上传都走这里）：
 * - 方式只有两种：直接上传（同源流式 multipart / 注入管线）与输入链接
 *   （后端 /files/import 转存或注入实现），文件站仅提供跳转链接；
 * - `target` 决定直传管线：
 *   · assets       → POST /files/upload（category=assets，题图/附件）；
 *   · testdata     → POST /files/upload（category=testdata，评测源码）；
 *   · problem-files→ POST /problems/{slug}/files（题目文件空间，返回
 *                    path + UUID；文件夹选择时保留相对路径）；
 *   · local        → 不上传，仅把所选文件回调给宿主（新建态本地读取）；
 *   注入 `upload`/`importViaUrl`（云盘等自有管线）优先于 target。
 * - 统一回调 `uploaded(record, via, source)`：record = { id(UUID),
 *   path?(文件空间相对位置), name? }，source 为原始 File（宿主需要
 *   本地内容/相对路径时使用）。
 */
export type UploadedFile = { id: string; path?: string; name?: string }
export type UploadTarget = 'assets' | 'testdata' | 'problem-files' | 'local'
export type UploadVia = 'direct' | 'link'

const props = withDefaults(
  defineProps<{
    target?: UploadTarget
    /** testdata / problem-files 目标所属题目。 */
    problemSlug?: string
    /** problem-files 目标的上传目录（''=根）。 */
    uploadDir?: string
    accept?: string
    /** 自有管线注入的直传实现（云盘建节点等）；返回含 id 的记录。 */
    upload?: (
      file: File,
      onProgress: (percent: number) => void,
    ) => Promise<Pick<StoredFile, 'id'> & { path?: string }>
    /** 自有管线注入的外链导入实现；提供后「输入链接」可用。 */
    importViaUrl?: (url: string, file?: File) => Promise<Pick<StoredFile, 'id'>>
    /** 链接导入时提示后端的文件名/内容类型（直传以所选文件为准）。 */
    name?: string
    contentType?: string
    buttonLabel?: string
    compact?: boolean
    /** 允许一次选择多个文件（逐个上传、逐个回调）。 */
    multiple?: boolean
    /** 允许选择文件夹（webkitdirectory，相对路径随 File 携带）。 */
    directory?: boolean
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
    upload: undefined,
    importViaUrl: undefined,
  },
)
const emit = defineEmits<{
  uploaded: [file: UploadedFile, via: UploadVia, source?: File]
}>()
const { t } = useI18n()

type Method = 'direct' | 'link'
const method = ref<Method>('direct')
const pickedFiles = ref<File[]>([])
const phase = ref<'idle' | 'uploading' | 'transfer'>('idle')
const progress = ref(0)
const url = ref('')
const busy = computed(() => phase.value !== 'idle')

/** 输入链接可用：注入实现（云盘）、assets/testdata 转存（/files/import）
 * 或题目文件空间（/problems/{slug}/files/import，存入 uploadDir）。 */
const linkAvailable = computed(
  () =>
    Boolean(props.importViaUrl) ||
    props.target === 'assets' ||
    props.target === 'testdata' ||
    props.target === 'problem-files',
)
const siteLinks = computed(() => importHosts)

const fileInput = ref<HTMLInputElement | null>(null)
function openPicker() {
  fileInput.value?.click()
}
defineExpose({ openPicker })

function pick(event: Event) {
  pickedFiles.value = [...((event.target as HTMLInputElement).files ?? [])]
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

/** 单文件直传：按 target/注入选择管线，返回统一记录。 */
async function uploadOne(
  file: File,
  onProgress: (percent: number) => void,
): Promise<UploadedFile> {
  if (props.upload) {
    const stored = await props.upload(file, onProgress)
    return { id: stored.id, path: stored.path }
  }
  if (props.target === 'local') return { id: '', name: file.name }
  if (props.target === 'problem-files') {
    const [entry] = await problemFilesApi.upload(
      props.problemSlug,
      [{ file, dir: relativeDir(file) }],
      onProgress,
    )
    return entry
  }
  const stored = await fileApi.uploadMultipart(
    props.target === 'testdata'
      ? { category: 'testdata', problemSlug: props.problemSlug, file }
      : { category: 'assets', file },
    onProgress,
  )
  return { id: stored.id, name: file.name }
}

async function transferLink(link: string, file?: File): Promise<boolean> {
  phase.value = 'transfer'
  try {
    if (props.target === 'problem-files') {
      const [entry] = (
        await problemFilesApi.importUrl(
          props.problemSlug,
          link,
          props.uploadDir,
        )
      ).items
      notify(
        t('fileImport.imported', { id: entry.path ?? entry.id }),
        'success',
      )
      url.value = ''
      pickedFiles.value = []
      emit('uploaded', entry, 'link', file)
      return true
    }
    let stored: Pick<StoredFile, 'id'>
    if (props.importViaUrl) stored = await props.importViaUrl(link, file)
    else if (props.target === 'testdata')
      stored = await fileApi.importFile({
        category: 'testdata',
        problemSlug: props.problemSlug,
        url: link,
        name: file?.name ?? props.name,
        contentType: file?.type || props.contentType,
      })
    else
      stored = await fileApi.importFile({
        category: 'assets',
        url: link,
        name: file?.name ?? props.name,
        contentType: file?.type || props.contentType,
      })
    notify(t('fileImport.imported', { id: stored.id }), 'success')
    url.value = ''
    pickedFiles.value = []
    emit('uploaded', { id: stored.id }, 'link', file)
    return true
  } catch (error) {
    notify(getApiErrorMessage(error), 'error')
    return false
  } finally {
    phase.value = 'idle'
    progress.value = 0
  }
}

async function submit() {
  if (busy.value) return
  if (method.value === 'link') {
    const link = url.value.trim()
    if (!isValidImportUrl(link)) {
      notify(t('fileImport.invalidUrl'), 'error')
      return
    }
    await transferLink(link)
    return
  }
  const queue = props.multiple
    ? pickedFiles.value
    : pickedFiles.value.slice(0, 1)
  if (queue.length === 0) return
  if (props.target !== 'local') {
    for (const file of queue)
      if (file.size > IMPORT_MAX_BYTES) {
        notify(t('fileImport.tooLarge'), 'error')
        return
      }
  }
  phase.value = 'uploading'
  progress.value = 0
  try {
    for (const [index, file] of queue.entries()) {
      const share = (p: number) =>
        (progress.value = Math.round((index * 100 + p) / queue.length))
      const record = await uploadOne(file, share)
      emit('uploaded', record, 'direct', file)
      if (props.target !== 'local')
        notify(
          t('fileImport.uploaded', { name: record.path ?? record.id }),
          'success',
        )
    }
    pickedFiles.value = []
  } catch (error) {
    notify(getApiErrorMessage(error), 'error')
  } finally {
    phase.value = 'idle'
    progress.value = 0
  }
}
</script>

<template>
  <div class="upload-field" :class="{ 'upload-field--compact': compact }">
    <div class="upload-row">
      <!-- 选文件控件（无文字标签）；链接方式下显示站点跳转 + 链接框 -->
      <template v-if="method === 'direct'">
        <button
          type="button"
          class="upload-pick"
          :title="t('fileImport.pickFile')"
          :aria-label="t('fileImport.pickFile')"
          :disabled="busy"
          @click="openPicker"
        >
          <span aria-hidden="true">{{
            phase === 'uploading' ? progress + '%' : '📁'
          }}</span>
        </button>
        <input
          ref="fileInput"
          type="file"
          class="sr-only"
          :accept="accept"
          :multiple="multiple || undefined"
          :webkitdirectory="directory || undefined"
          :disabled="busy"
          @change="pick"
        />
      </template>
      <template v-else>
        <a
          v-for="site in siteLinks"
          :key="site.id"
          :href="site.siteUrl"
          target="_blank"
          rel="noopener noreferrer"
          class="upload-site-link"
          >↗ {{ site.siteName || t(site.labelKey) }}</a
        >
        <input
          v-model="url"
          type="url"
          class="upload-url"
          :placeholder="t('fileImport.placeholder')"
          :disabled="busy"
          spellcheck="false"
        />
      </template>
      <select
        v-model="method"
        class="upload-method"
        :aria-label="t('fileImport.providerLabel')"
        :disabled="busy"
      >
        <option value="direct">
          {{ t('fileImport.providerDirect') }}
        </option>
        <option v-if="linkAvailable" value="link">
          {{ t('fileImport.providerLink') }}
        </option>
      </select>
      <button
        type="button"
        class="secondary upload-submit"
        :disabled="busy || (pickedFiles.length === 0 && method === 'direct')"
        @click="submit"
      >
        {{ buttonLabel || t('fileImport.submitHost') }}
      </button>
    </div>
    <progress
      v-if="phase === 'uploading' && progress > 0"
      max="100"
      :value="progress"
      aria-label="upload progress"
    >
      {{ progress }}%
    </progress>
  </div>
</template>

<style scoped>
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
  gap: 0;
  border: 1px solid color-mix(in srgb, var(--primary) 35%, transparent);
  border-radius: 4px;
  background: var(--primary-soft);
}
.upload-field--compact
  .upload-row
  > :is(button, select, input:not([type='file'])) {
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
.upload-field--compact .upload-row > :last-child {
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
  min-width: 160px;
}
.upload-field--compact .upload-site-link {
  padding: 4px 8px;
}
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
.upload-site-link {
  white-space: nowrap;
  color: var(--primary);
  text-decoration: none;
  font-size: 13px;
}
.upload-site-link:hover {
  text-decoration: underline;
}
.upload-url {
  flex: 1;
  min-width: 200px;
}
progress {
  width: 100%;
}
</style>
