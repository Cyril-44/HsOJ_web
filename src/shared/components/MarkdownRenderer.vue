<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'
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

const props = defineProps<{ source: string }>()
const md = createMarkdownRenderer()
const root = ref<HTMLElement | null>(null)
const rendered = ref('')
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
    const current = generation
    rendered.value = sanitizedResourceHtml(md.render(props.source))
    await nextTick()
    if (!root.value || current !== generation) return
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
    v-html="rendered"
  />
</template>
