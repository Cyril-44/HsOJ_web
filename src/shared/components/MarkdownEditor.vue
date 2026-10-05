<script setup lang="ts">
import { computed, defineAsyncComponent, ref, useId } from 'vue'
import 'md-editor-v3/lib/style.css'
import FileUploadField from '../../features/file/FileUploadField.vue'
import MarkdownRenderer from './MarkdownRenderer.vue'
import { sanitizedResourceHtml } from '../files/markdown-assets'
import { useI18n } from 'vue-i18n'
import { useTheme } from '../theme/useTheme'
import { useLocale } from '../i18n/useLocale'

/**
 * 全站统一的 Markdown 编辑器（md-editor-v3 封装，与题目编辑同款）：
 * 主题跟随明暗切换、界面语言跟随 i18n、预览经 DOMPurify 净化。
 * 涉及 Markdown 的编辑框一律使用本组件。
 */
// 编辑器主体按需加载（744 KB 家族块），不阻塞首屏。
const MdEditor = defineAsyncComponent(() =>
  import('md-editor-v3').then((module) => module.MdEditor),
)

const props = withDefaults(
  defineProps<{
    /** 表单字段可能是可选值；编辑器内部按空串处理。 */
    modelValue?: string
    placeholder?: string
    /** 编辑器高度，默认 300px。 */
    height?: string
    /** 同页多个编辑器时的 DOM id（会净化为 CSS id 安全字符）。 */
    editorId?: string
  }>(),
  { modelValue: '', placeholder: '', height: '300px', editorId: undefined },
)

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()

const { isDark } = useTheme()
const { locale } = useLocale()
const autoId = useId()

const editorTheme = computed(() => (isDark.value ? 'dark' : 'light'))
const editorLanguage = computed(() => locale.value)

/**
 * md-editor-v3 会把 id 拼进 CSS 选择器（如 `#{id} .cm-scroller`）：
 * id 里的点号会被解析成 class、导致 DOM 查询为 null 并在挂载钩子里
 * 崩溃（addEventListener of null）连锁卡死页面。这里统一净化为
 * [a-zA-Z0-9_-]，未传时用 Vue useId 生成唯一 id。
 */
const resolvedId = computed(() => {
  const raw = props.editorId ?? autoId
  return raw.replace(/[^a-zA-Z0-9_-]/g, '-')
})

/** 预览与题面渲染同一条净化管线（Markdown → DOMPurify）。 */
function sanitizePreview(html: string): string {
  return sanitizedResourceHtml(html)
}
const { t } = useI18n()
const showPreview = ref(false)
/** 插入 markdown 引用：栅格图加 ! 前缀，label 交给调用方决定。 */
function insertAttachment(id: string, contentType: string, label: string) {
  const raster = [
    'image/png',
    'image/jpeg',
    'image/gif',
    'image/webp',
    'image/avif',
    'image/bmp',
  ].includes(contentType)
  const safe = label.replace(/[\[\]\\]/g, '_')
  emit(
    'update:modelValue',
    `${props.modelValue}\n${raster ? '!' : ''}[${safe}](/files/${id}/raw)\n`,
  )
  showPreview.value = true
}
function insertAttachmentByUrl(id: string, contentType: string) {
  insertAttachment(id, contentType, id)
}
</script>

<template>
  <div class="markdown-editor-shell">
    <div class="button-row">
      <FileUploadField
        compact
        :button-label="t('files.uploadAsset')"
        @uploaded="
          (file, via, source) =>
            via === 'direct'
              ? insertAttachment(file.id, source?.type || 'application/octet-stream', file.name ?? file.id)
              : insertAttachmentByUrl(file.id, 'application/octet-stream')
        "
      />
      <button
        type="button"
        class="small-button"
        @click="showPreview = !showPreview"
      >
        {{ t('files.preview') }}
      </button>
    </div>
    <MdEditor
      :id="resolvedId"
      :model-value="modelValue ?? ''"
      :theme="editorTheme"
      :language="editorLanguage"
      :sanitize="sanitizePreview"
      :no-prettier="true"
      :no-upload-img="true"
      :preview="false"
      :toolbars-exclude="['preview', 'htmlPreview']"
      :no-mermaid="true"
      :placeholder="placeholder"
      :style="{ height, width: '100%' }"
      @update:model-value="(value: string) => emit('update:modelValue', value)"
    />
    <MarkdownRenderer
      v-if="showPreview"
      :source="modelValue ?? ''"
      class="card"
    />
  </div>
</template>
