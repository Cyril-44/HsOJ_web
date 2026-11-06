<script setup lang="ts">
import { nextTick, ref, shallowRef, watch } from 'vue'
import 'highlight.js/styles/github.min.css'
import 'katex/dist/katex.min.css'
import { createMarkdownRenderer } from '../markdown/createMarkdownRenderer'
import { sanitizedResourceHtml } from '../files/markdown-assets'
import { useMarkdownAttachments } from '../files/markdown-attachments'
import CodeCopyButton from './CodeCopyButton.vue'

const props = defineProps<{ source: string }>()
const md = createMarkdownRenderer()
const root = ref<HTMLElement | null>(null)
const rendered = ref('')
const codeBlocks = shallowRef<Array<{ target: HTMLElement; source: string }>>([])
let renderGeneration = 0
const attachments = useMarkdownAttachments(root)
watch(
  [() => props.source, root],
  async () => {
    const current = ++renderGeneration
    codeBlocks.value = []
    const html = sanitizedResourceHtml(md.render(props.source))
    rendered.value = html
    attachments.sync(html)
    await nextTick()
    if (!root.value || current !== renderGeneration) return
    codeBlocks.value = [...root.value.querySelectorAll('pre > code')].map((code) => {
      const pre = code.parentElement!
      // The normalized HTML can be identical after a source-only change.
      // Vue then keeps the existing nodes, including our toolbar containers.
      if (pre.parentElement?.classList.contains('markdown-code-block')) {
        return {
          target: pre.parentElement.querySelector<HTMLElement>('.markdown-code-toolbar')!,
          source: code.textContent ?? '',
        }
      }
      const wrapper = document.createElement('div')
      wrapper.className = 'markdown-code-block'
      const target = document.createElement('div')
      target.className = 'markdown-code-toolbar'
      pre.replaceWith(wrapper)
      wrapper.append(target, pre)
      return { target, source: code.textContent ?? '' }
    })
    attachments.hydrate()
  },
  { flush: 'post', immediate: true },
)
</script>
<template>
  <div
    ref="root"
    class="markdown-body"
    @click="attachments.handleClick"
  >
    <!-- Content is sanitized before authenticated attachments and code tools are attached. -->
    <!-- eslint-disable-next-line vue/no-v-html -->
    <div v-html="rendered" />
    <Teleport
      v-for="(block, index) in codeBlocks"
      :key="index"
      :to="block.target"
    >
      <CodeCopyButton :source="block.source" />
    </Teleport>
  </div>
</template>

<style scoped>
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
.markdown-body :deep(.markdown-code-block > pre) {
  margin: 0;
  border: 0;
  border-radius: 0;
}
</style>
