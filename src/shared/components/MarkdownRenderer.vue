<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import 'highlight.js/styles/github.min.css'
import 'katex/dist/katex.min.css'
import { createMarkdownRenderer } from '../markdown/createMarkdownRenderer'
import { sanitizedResourceHtml } from '../files/markdown-assets'
import { fileApi, downloadFile, isRasterImage } from '../../features/file/api'
import {
  createResourceUrl,
  releaseResourceUrl,
  resourceGeneration,
} from '../files/resources'
import { getApiErrorMessage } from '../api/http'
import { notify } from '../notifications/notifications'
import CodeCopyButton from './CodeCopyButton.vue'

const props = defineProps<{ source: string }>()
const md = createMarkdownRenderer()
const root = ref<HTMLElement | null>(null)
const rendered = ref('')
const codeBlocks = shallowRef<Array<{ target: HTMLElement; source: string }>>([])
let generation = 0
const urls = new Set<string>()
function clear() {
  generation++
  for (const url of urls) releaseResourceUrl(url)
  urls.clear()
  root.value
    ?.querySelectorAll<HTMLElement>('a[data-file-image]')
    .forEach((link) => {
      link.textContent = link.dataset.fileName || ''
    })
}
watch(resourceGeneration, clear, { flush: 'sync' })
watch(
  [() => props.source, root],
  async () => {
    clear()
    codeBlocks.value = []
    const current = generation
    rendered.value = sanitizedResourceHtml(md.render(props.source))
    await nextTick()
    if (!root.value || current !== generation) return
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
    const links = [
      ...root.value.querySelectorAll<HTMLAnchorElement>('a[data-file-image]'),
    ]
    await Promise.all(
      links.map(async (link) => {
        try {
          const blob = await fileApi.blob(link.dataset.fileId!, 'assets')
          if (
            current !== generation ||
            !root.value?.contains(link) ||
            !isRasterImage(blob)
          )
            return
          const url = createResourceUrl(blob)
          urls.add(url)
          const img = document.createElement('img')
          img.alt = link.textContent || ''
          img.src = url
          // Keep the authenticated attachment link around the safe image.
          link.textContent = ''
          link.append(img)
        } catch (error) {
          if (current === generation) {
            link.title = getApiErrorMessage(error)
            notify(link.title, 'error')
          }
        }
      }),
    )
  },
  { flush: 'post', immediate: true },
)
async function onClick(event: MouseEvent) {
  const link = (event.target as Element).closest<HTMLAnchorElement>(
    'a[data-file-id]',
  )
  if (!link) return
  event.preventDefault()
  try {
    await downloadFile(link.dataset.fileId!, link.dataset.fileName!, 'assets')
  } catch (error) {
    notify(getApiErrorMessage(error), 'error')
  }
}
onBeforeUnmount(clear)
</script>
<template>
  <div
    ref="root"
    class="markdown-body"
    @click="onClick"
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
