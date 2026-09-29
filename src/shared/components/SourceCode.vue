<script setup lang="ts">
import { ref, computed } from 'vue'
import DOMPurify from 'dompurify'
import 'highlight.js/styles/github.min.css'
import { highlightCode } from '../markdown/createMarkdownRenderer'
import { useI18n } from 'vue-i18n'
import { copyText } from '../clipboard/clipboard'
import { notify } from '../notifications/notifications'
const { t } = useI18n()
const copying = ref(false)
async function copy() {
  copying.value = true
  try {
    const ok = await copyText(props.source)
    if (ok) notify(t('sourceCopy.copied'), 'success')
    else notify(t('sourceCopy.failed'), 'error')
  } finally {
    copying.value = false
  }
}
const props = defineProps<{
  source: string
  language: string
  /** 头部行文案（如「C++ 17 · -O2 -std=c++17」），空则只显示复制按钮。 */
  meta?: string
}>()
const highlighted = computed(() =>
  DOMPurify.sanitize(highlightCode(props.source, props.language), {
    ALLOWED_TAGS: ['span'],
    ALLOWED_ATTR: ['class'],
  }),
)
</script>
<template>
  <div class="markdown-body source-code">
    <div class="source-head">
      <span
        v-if="meta"
        class="source-meta mono"
      >{{ meta }}</span>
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
    </div>
    <!-- Only sanitized highlighter spans/classes are inserted; source is not Markdown. -->
    <!-- eslint-disable-next-line vue/no-v-html, vue/max-attributes-per-line -->
    <pre v-if="highlighted"><code class="hljs" v-html="highlighted" /></pre>
    <pre v-else><code class="hljs">{{ source }}</code></pre>
  </div>
</template>
<style scoped>
.source-code { position: relative; }
.source-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 6px 10px;
  border: 1px solid var(--border);
  border-bottom: none;
  border-radius: 8px 8px 0 0;
  background: var(--surface-muted, #8881);
}
.source-meta {
  min-width: 0;
  font-size: 12.5px;
  opacity: 0.85;
  overflow-wrap: anywhere;
}
.source-code pre { max-height: 480px; overflow: auto; border-top-left-radius: 0; border-top-right-radius: 0; }
.source-code code { white-space: pre; tab-size: 4; }
</style>
