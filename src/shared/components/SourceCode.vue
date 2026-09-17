<script setup lang="ts">
import { computed } from 'vue'
import DOMPurify from 'dompurify'
import 'highlight.js/styles/github.min.css'
import { highlightCode } from '../markdown/createMarkdownRenderer'
const props = defineProps<{ source: string; language: string }>()
const highlighted = computed(() =>
  DOMPurify.sanitize(highlightCode(props.source, props.language), {
    ALLOWED_TAGS: ['span'],
    ALLOWED_ATTR: ['class'],
  }),
)
</script>
<template>
  <div class="markdown-body source-code">
    <!-- Only sanitized highlighter spans/classes are inserted; source is not Markdown. -->
    <!-- eslint-disable-next-line vue/no-v-html, vue/max-attributes-per-line -->
    <pre v-if="highlighted"><code class="hljs" v-html="highlighted" /></pre>
    <pre v-else><code class="hljs">{{ source }}</code></pre>
  </div>
</template>
<style scoped>
.source-code pre { max-height: 480px; overflow: auto; }
.source-code code { white-space: pre; tab-size: 4; }
</style>
