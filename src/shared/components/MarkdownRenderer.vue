<script setup lang="ts">
import MarkdownIt from 'markdown-it'
import texmath from 'markdown-it-texmath'
import katex from 'katex'
import DOMPurify from 'dompurify'
import 'katex/dist/katex.min.css'

const props = defineProps<{ source: string }>()
const md = new MarkdownIt({ html: false, linkify: true }).use(texmath, {
  engine: katex,
  delimiters: 'dollars',
})
const rendered = () => DOMPurify.sanitize(md.render(props.source))
</script>
<template>
  <div
    class="markdown-body"
    v-html="rendered()"
  />
</template>
