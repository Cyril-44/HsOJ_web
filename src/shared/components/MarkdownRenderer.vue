<script setup lang="ts">
import { defineAsyncComponent, nextTick, onMounted, ref, shallowRef, useId, watch } from 'vue'
import 'md-editor-v3/lib/style.css'
import '../markdown/diagram-fallback.css'
import 'highlight.js/styles/github.min.css'
import 'katex/dist/katex.min.css'
import { sanitizedResourceHtml } from '../files/markdown-assets'
import { useMarkdownAttachments } from '../files/markdown-attachments'
import CodeCopyButton from './CodeCopyButton.vue'
import { configureMarkdownEditorAssets } from '../markdown/editor-assets'
import { useTheme } from '../theme/useTheme'
import { sanitizeMermaidSvg } from '../markdown/diagram-assets'
import type { AttachmentScope } from '../files/attachment-scope'

const MdPreview = defineAsyncComponent(async () => {
  const module = await import('md-editor-v3')
  await configureMarkdownEditorAssets(module)
  return module.MdPreview
})

const props = defineProps<{ source: string; attachmentScope?: AttachmentScope }>()
const previewId = `markdown-preview-${useId().replace(/[^a-zA-Z0-9_-]/g, '-')}`
const root = ref<HTMLElement | null>(null)
const rendered = shallowRef<Array<{ target: HTMLElement; source: string }>>([])
let renderGeneration = 0
const attachments = useMarkdownAttachments(root, () => props.attachmentScope)
const { isDark } = useTheme()
const editorTheme = () => (isDark.value ? 'dark' : 'light')

function handleHtmlChanged(html: string) {
  attachments.sync(html)
  void hydrateCodeCopy()
}

async function hydrateCodeCopy() {
  const current = ++renderGeneration
  await nextTick()
  if (!root.value || current !== renderGeneration) return
  rendered.value = [...root.value.querySelectorAll('pre > code')].map((code) => {
    const pre = code.parentElement!
    let wrapper = pre.parentElement
    if (!wrapper?.classList.contains('markdown-code-block')) {
      wrapper = document.createElement('div')
      wrapper.className = 'markdown-code-block'
      const toolbar = document.createElement('div')
      toolbar.className = 'markdown-code-toolbar'
      pre.replaceWith(wrapper)
      wrapper.append(toolbar, pre)
    }
    const target = wrapper.querySelector<HTMLElement>('.markdown-code-toolbar')
    return target ? { target, source: code.textContent ?? '' } : null
  }).filter((block): block is { target: HTMLElement; source: string } => Boolean(block))
  attachments.hydrate()
}

watch(() => props.source, () => { void hydrateCodeCopy() })
onMounted(() => { void hydrateCodeCopy() })
</script>

<template>
  <div ref="root" class="markdown-body" @click="attachments.handleClick">
    <MdPreview
      :id="previewId"
      :model-value="source"
      :theme="editorTheme()"
      :sanitize="sanitizedResourceHtml"
      :sanitize-mermaid="sanitizeMermaidSvg"
      :no-highlight="false"
      :no-katex="false"
      :no-mermaid="false"
      :no-echarts="false"
      :code-foldable="false"
      :show-code-row-number="false"
      @on-html-changed="handleHtmlChanged"
    />
    <Teleport v-for="(block, index) in rendered" :key="index" :to="block.target">
      <CodeCopyButton :source="block.source" />
    </Teleport>
  </div>
</template>

<style scoped>
.markdown-body :deep(.md-editor) {
  --md-bk-color: transparent;
  --md-color: inherit;
  height: auto;
  overflow: visible;
  border: 0;
  background: transparent;
}
.markdown-body :deep(.md-editor-preview) { padding: 0; }
.markdown-body :deep(.md-editor-preview-wrapper) { overflow: visible; }
.markdown-body :deep(.md-editor-code-head) { display: none; }
.markdown-body :deep(.md-editor-code-copy),
.markdown-body :deep(.md-editor-copy-button) { display: none; }
.markdown-body :deep(.markdown-code-block) {
  min-width: 0;
  margin: 16px 0;
  overflow: hidden;
  border: 1px solid var(--border);
  border-radius: 8px;
}
.markdown-body :deep(.markdown-code-toolbar) {
  display: flex;
  justify-content: flex-end;
  padding: 3px 6px;
  border-bottom: 1px solid var(--border);
  background: var(--surface-muted);
}
.markdown-body :deep(.markdown-code-block > pre) { margin: 0; border: 0; border-radius: 0; }
</style>
