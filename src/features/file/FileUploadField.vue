<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { fileApi, isValidImportUrl } from './api'
import { IMPORT_MAX_BYTES, importHosts, type ImportHostId } from './import-hosts'
import type { FileCategory, StoredFile } from './types'
import { notify } from '../../shared/notifications/notifications'
import { getApiErrorMessage } from '../../shared/api/http'

/**
 * 全站统一上传控件：左侧选文件，右侧下拉选上传方式——
 * 1. 直接上传：同源 POST /files/upload 流式 multipart（无 CORS、≤200MiB）；
 * 2. Pixeldrain：浏览器直传文件站再由服务器转存（省站内带宽）；
 * 3. 其余服务商（file.io/tmpfile.link/s.ee/0x0.st）：在文件站网页上传后
 *    粘贴链接交给 /files/import（这些站点的上传接口没有放行 CORS，
 *    浏览器无法直传——详见 import-hosts.ts 的实测说明）。
 * 云盘等 userdata 场景通过 upload 插槽注入自定义直传（不支持中转）。
 */
const props = withDefaults(
  defineProps<{
    category?: Extract<FileCategory, 'testdata' | 'assets'>
    problemSlug?: string
    accept?: string
    /**
     * userdata 等自有管线注入的直传实现；只要求返回一个含 id 的记录
     * （云盘返回节点）。
     */
    upload?: (
      file: File,
      onProgress: (percent: number) => void,
    ) => Promise<Pick<StoredFile, 'id'>>
    /**
     * 自有管线注入的外链导入实现（云盘用 url 建节点）。提供后即使有
     * upload 注入也显示“粘贴链接 / 文件站”方式。
     */
    importViaUrl?: (url: string, file?: File) => Promise<Pick<StoredFile, 'id'>>
    /** 提示后端的文件名/内容类型（如 PDF），直传时以所选文件为准。 */
    name?: string
    contentType?: string
    buttonLabel?: string
    compact?: boolean
  }>(),
  {
    category: 'assets',
    problemSlug: '',
    accept: '',
    name: '',
    contentType: '',
    buttonLabel: '',
    compact: false,
    upload: undefined,
    importViaUrl: undefined,
  },
)
const emit = defineEmits<{ uploaded: [file: StoredFile, via: string] }>()
const { t } = useI18n()

type Method = 'direct' | 'paste' | ImportHostId
const method = ref<Method>('direct')
const pickedFile = ref<File | null>(null)
const phase = ref<'idle' | 'uploading' | 'transfer'>('idle')
const progress = ref(0)
const url = ref('')
const busy = computed(() => phase.value !== 'idle')

const providers = computed(() =>
  props.upload && !props.importViaUrl
    ? []
    : importHosts.filter((host) => host.id !== 'paste'),
)
const methodHost = computed(() =>
  importHosts.find((host) => host.id === method.value) ?? null,
)
/** 粘贴型方式（手动粘贴或未放行直传的文件站）：只显示链接框 + 跳转。 */
const pasteLike = computed(
  () => method.value === 'paste' || (methodHost.value !== null && !methodHost.value.upload),
)
/** 当前选中文件站的官网上传页；通用粘贴时列出全部站点。 */
const siteLinks = computed(() => {
  if (methodHost.value?.siteUrl) return [methodHost.value]
  return providers.value.filter((host) => host.siteUrl)
})

function pick(event: Event) {
  pickedFile.value = (event.target as HTMLInputElement).files?.[0] ?? null
}

async function transferLink(link: string, file?: File) {
  phase.value = 'transfer'
  try {
    if (props.importViaUrl) {
      const imported = await props.importViaUrl(link, file)
      notify(t('fileImport.imported', { id: imported.id }), 'success')
      url.value = ''
      pickedFile.value = null
      emit('uploaded', imported as StoredFile, method.value === 'paste' ? 'paste' : method.value)
      return true
    }
    const stored =
      (props.category ?? 'assets') === 'testdata'
        ? await fileApi.importFile({
            category: 'testdata',
            problemSlug: props.problemSlug ?? '',
            url: link,
            name: file?.name ?? props.name,
            contentType: file?.type || props.contentType,
          })
        : await fileApi.importFile({
            category: 'assets',
            url: link,
            name: file?.name ?? props.name,
            contentType: file?.type || props.contentType,
          })
    notify(t('fileImport.imported', { id: stored.id }), 'success')
    url.value = ''
    pickedFile.value = null
    emit('uploaded', stored, method.value === 'paste' ? 'paste' : method.value)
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
  // 粘贴型方式不需要本地文件，先于文件检查处理。
  if (pasteLike.value) {
    const link = url.value.trim()
    if (!isValidImportUrl(link)) {
      notify(t('fileImport.invalidUrl'), 'error')
      return
    }
    await transferLink(link)
    return
  }
  const file = pickedFile.value
  if (!file) return
  if (file.size > IMPORT_MAX_BYTES) {
    notify(t('fileImport.tooLarge'), 'error')
    return
  }
  const host = methodHost.value
  if (host && host.upload) {
    phase.value = 'uploading'
    progress.value = 0
    try {
      const link = await host.upload(file, (p) => (progress.value = p))
      const ok = await transferLink(link, file)
      if (!ok) notify(t('fileImport.oneTimeHint'), 'info')
    } catch {
      notify(t('fileImport.hostFailed'), 'error')
    } finally {
      phase.value = 'idle'
      progress.value = 0
    }
    return
  }
  // 直接上传：注入管线（云盘）或 /files/upload multipart。
  phase.value = 'uploading'
  progress.value = 0
  try {
    const stored = (await (props.upload
      ? props.upload(file, (p) => (progress.value = p))
      : props.category === 'testdata'
        ? fileApi.uploadMultipart(
            { category: 'testdata', problemSlug: props.problemSlug ?? '', file },
            (p) => (progress.value = p),
          )
        : fileApi.uploadMultipart(
            { category: 'assets', file },
            (p) => (progress.value = p),
          ))) as StoredFile
    emit('uploaded', stored, 'direct')
    notify(t('fileImport.uploaded', { name: stored.id }), 'success')
    pickedFile.value = null
  } catch (error) {
    notify(getApiErrorMessage(error), 'error')
  } finally {
    phase.value = 'idle'
    progress.value = 0
  }
}
</script>

<template>
  <div
    class="upload-field"
    :class="{ 'upload-field--compact': compact }"
  >
    <div class="upload-row">
      <label
        v-if="!pasteLike"
        class="upload-pick"
      >
        {{
          phase === 'uploading'
            ? t('fileImport.hostUploading', { percent: progress })
            : phase === 'transfer'
              ? t('fileImport.transferring')
              : t('fileImport.pickFile')
        }}<input
          type="file"
          :accept="accept"
          :disabled="busy"
          @change="pick"
        >
      </label>
      <template v-else>
        <a
          v-for="site in siteLinks"
          :key="site.id"
          :href="site.siteUrl"
          target="_blank"
          rel="noopener noreferrer"
          class="upload-site-link"
        >↗ {{ site.siteName || t(site.labelKey) }}</a>
        <input
          v-model="url"
          type="url"
          class="upload-url"
          :placeholder="t('fileImport.placeholder')"
          :disabled="busy"
          spellcheck="false"
        >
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
        <option
          v-if="providers.length > 0"
          value="paste"
        >
          {{ t('fileImport.providerPaste') }}
        </option>
        <option
          v-for="host in providers"
          :key="host.id"
          :value="host.id"
        >
          {{ t(host.labelKey) }}
        </option>
      </select>
      <button
        type="button"
        class="secondary"
        :disabled="busy || (!pickedFile && !pasteLike)"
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
    <p
      v-if="methodHost?.noteKey && pasteLike"
      class="muted upload-hint"
    >
      {{ t(methodHost.noteKey) }}
    </p>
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
.upload-pick {
  flex: 1;
  min-width: 200px;
}
.upload-field--compact .upload-row {
  flex-wrap: nowrap;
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
.upload-hint {
  margin: 0;
  font-size: 12px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
progress {
  width: 100%;
}
</style>
