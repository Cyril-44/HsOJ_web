<script setup lang="ts">
import { computed, defineAsyncComponent, ref, useId } from 'vue'
import 'md-editor-v3/lib/style.css'
import '../markdown/diagram-fallback.css'
import FileUploadField from '../../features/file/FileUploadField.vue'
import {
  isSafeRasterImageType,
  markdownAttachmentLabel,
  sanitizedResourceHtml,
} from '../files/markdown-assets'
import { useMarkdownAttachments } from '../files/markdown-attachments'
import { useI18n } from 'vue-i18n'
import { useTheme } from '../theme/useTheme'
import { useLocale } from '../i18n/useLocale'
import { configureMarkdownEditorAssets } from '../markdown/editor-assets'
import { sanitizeMermaidSvg } from '../markdown/diagram-assets'
import type { AttachmentScope } from '../files/attachment-scope'

/**
 * 全站统一的 Markdown 编辑器（md-editor-v3 封装，与题目编辑同款）：
 * 主题跟随明暗切换、界面语言跟随 i18n、预览经 DOMPurify 净化。
 * 涉及 Markdown 的编辑框一律使用本组件。
 */
// 编辑器主体按需加载（744 KB 家族块），不阻塞首屏。
const MdEditor = defineAsyncComponent(async () => {
  const module = await import('md-editor-v3')
  await configureMarkdownEditorAssets(module)
  return module.MdEditor
})

const props = withDefaults(
  defineProps<{
    /** 表单字段可能是可选值；编辑器内部按空串处理。 */
    modelValue?: string
    placeholder?: string
    /** 编辑器高度，默认 300px。 */
    height?: string
    /** 同页多个编辑器时的 DOM id（会净化为 CSS id 安全字符）。 */
    editorId?: string
    attachmentScope?: AttachmentScope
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
const root = ref<HTMLElement | null>(null)
const attachments = useMarkdownAttachments(root, () => props.attachmentScope)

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
/** 插入 markdown 引用：栅格图加 ! 前缀，label 交给调用方决定。 */
function insertAttachment(id: string, contentType: string, label: string) {
  const raster = isSafeRasterImageType(contentType)
  const safe = markdownAttachmentLabel(label, id)
  emit(
    'update:modelValue',
    `${props.modelValue}\n${raster ? '!' : ''}[${safe}](/assets/${id})\n`,
  )
}
function handlePreviewHtml(html: string) {
  attachments.sync(html)
}
</script>

<template>
  <div
    ref="root"
    class="markdown-editor-shell"
    @click="attachments.handleClick"
  >
    <FileUploadField
      compact
      :attachment-scope="attachmentScope"
      :button-label="t('files.uploadAsset')"
      @uploaded="
        (file, via, source) =>
          via === 'direct'
            ? insertAttachment(
              file.id,
              file.contentType || source?.type || 'application/octet-stream',
              file.name ?? file.id,
            )
            : insertAttachment(
              file.id,
              file.contentType || 'application/octet-stream',
              file.name ?? file.id,
            )
      "
    />
    <!-- 预览使用插件原生分屏（左编辑右预览）：工具栏眼睛按钮切换，本组件不再自绘预览。 -->
    <MdEditor
      :id="resolvedId"
      :model-value="modelValue ?? ''"
      :theme="editorTheme"
      :language="editorLanguage"
      :sanitize="sanitizePreview"
      :sanitize-mermaid="sanitizeMermaidSvg"
      :no-prettier="true"
      :no-upload-img="true"
      :no-mermaid="false"
      :no-echarts="false"
      :placeholder="placeholder"
      :style="{ height, width: '100%' }"
      @on-html-changed="handlePreviewHtml"
      @update:model-value="(value: string) => emit('update:modelValue', value)"
    />
  </div>
</template>

<style scoped>
.markdown-editor-shell {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}

:global(:root[data-theme='light'] .markdown-editor-shell .md-editor-preview pre code[class*='language-']),
:global(:root[data-theme='light'] .markdown-editor-shell .md-editor-preview code[class*='language-']) {
  background: #fafafa;
  color: #383a42;
}

:global(:root[data-theme='dark'] .markdown-editor-shell .md-editor-preview pre code[class*='language-']),
:global(:root[data-theme='dark'] .markdown-editor-shell .md-editor-preview code[class*='language-']) {
  background: #282c34;
  color: #abb2bf;
}

:global(:root[data-theme='dark'] .md-editor-preview .hljs-comment),
:global(:root[data-theme='dark'] .md-editor-preview .hljs-quote) {
  color: #5c6370;
}

:global(:root[data-theme='dark'] .md-editor-preview .hljs-keyword),
:global(:root[data-theme='dark'] .md-editor-preview .hljs-selector-tag),
:global(:root[data-theme='dark'] .md-editor-preview .hljs-literal) {
  color: #c678dd;
}

:global(:root[data-theme='dark'] .md-editor-preview .hljs-string),
:global(:root[data-theme='dark'] .md-editor-preview .hljs-title) {
  color: #98c379;
}
</style>
