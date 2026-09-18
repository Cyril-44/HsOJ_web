<script setup lang="ts">
import { ref, computed } from 'vue'
import DOMPurify from 'dompurify'
import 'highlight.js/styles/github.min.css'
import { highlightCode } from '../markdown/createMarkdownRenderer'
import { useI18n } from 'vue-i18n'
import { notify } from '../notifications/notifications'
const { t } = useI18n()
const copying = ref(false)
async function copy() {
  copying.value = true
  try {
    await navigator.clipboard.writeText(props.source)
    notify(t('sourceCopy.copied'), 'success')
  } catch {
    notify(t('sourceCopy.failed'), 'error')
  } finally {
    copying.value = false
  }
}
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
    <button
      type="button"
      class="copy-source small-button"
      :disabled="copying"
      :title="$t('sourceCopy.copy')"
      :aria-label="$t('sourceCopy.copy')"
      @click="copy"
    >
      ⧉
    </button>
    <!-- Only sanitized highlighter spans/classes are inserted; source is not Markdown. -->
    <!-- eslint-disable-next-line vue/no-v-html, vue/max-attributes-per-line -->
    <pre v-if="highlighted"><code class="hljs" v-html="highlighted" /></pre>
    <pre v-else><code class="hljs">{{ source }}</code></pre>
  </div>
</template>
<style scoped>
.source-code { position: relative; }
.copy-source { position: absolute; top: 8px; right: 8px; z-index: 1; }
.source-code pre { padding-top: 36px; max-height: 480px; overflow: auto; }
.source-code code { white-space: pre; tab-size: 4; }
</style>
