<script setup lang="ts">
import DOMPurify from 'dompurify'
import 'highlight.js/styles/github.min.css'
import 'katex/dist/katex.min.css'
import { createMarkdownRenderer } from '../markdown/createMarkdownRenderer'

const props = defineProps<{ source: string }>()
const md = createMarkdownRenderer()
const rendered = () => DOMPurify.sanitize(md.render(props.source))
</script>
<template>
  <div
    class="markdown-body"
    v-html="rendered()"
  />
</template>
