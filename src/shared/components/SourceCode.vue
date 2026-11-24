<script setup lang="ts">
import { ref, computed, onBeforeUnmount } from 'vue'
import DOMPurify from 'dompurify'
import { highlightCode } from '../markdown/highlight'
import { useI18n } from 'vue-i18n'
import { copyText } from '../clipboard/clipboard'
import { notify } from '../notifications/notifications'
const { t } = useI18n()
const copying = ref(false)
const copied = ref(false)
let copiedTimer: ReturnType<typeof setTimeout> | undefined
onBeforeUnmount(() => clearTimeout(copiedTimer))
async function copy() {
  copying.value = true
  try {
    const ok = await copyText(props.source)
    if (ok) {
      copied.value = true
      clearTimeout(copiedTimer)
      copiedTimer = setTimeout(() => {
        copied.value = false
      }, 1800)
    } else notify(t('sourceCopy.failed'), 'error')
  } finally {
    copying.value = false
  }
}
const props = defineProps<{
  source: string
  language: string
  /** 头部行文案（如「C++ 17 · -O2 -std=c++17」），空则只显示复制按钮。 */
  meta?: string
  metaHint?: string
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
        :title="metaHint || meta"
      >{{
        meta
      }}</span>
      <button
        type="button"
        class="copy-source"
        :disabled="copying"
        :title="$t('sourceCopy.copy')"
        :aria-label="$t('sourceCopy.copy')"
        @click="copy"
      >
        <svg
          viewBox="0 0 20 20"
          aria-hidden="true"
        >
          <path
            v-if="copied"
            d="m4 10 4 4 8-8"
          />
          <g v-else>
            <rect
              x="7"
              y="7"
              width="9"
              height="10"
              rx="1.5"
            />
            <path d="M12 7V4a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h3" />
          </g>
        </svg>
        <span>{{ copied ? $t('sourceCopy.copiedShort') : 'Copy' }}</span>
      </button>
    </div>
    <!-- Only sanitized highlighter spans/classes are inserted; source is not Markdown. -->
    <!-- eslint-disable-next-line vue/no-v-html, vue/max-attributes-per-line -->
    <pre v-if="highlighted"><code class="hljs" v-html="highlighted" /></pre>
    <pre v-else><code class="hljs">{{ source }}</code></pre>
  </div>
</template>
<style scoped>
.source-code {
  position: relative;
  min-width: 0;
  overflow: hidden;
  border: 1px solid var(--border);
  border-radius: 5px;
  background: var(--surface-raised);
}
.source-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  min-height: 36px;
  padding: 0 0 0 12px;
  border-bottom: 1px solid var(--border);
  background: var(--surface-muted, #8881);
}
.source-meta {
  min-width: 0;
  font-size: 12.5px;
  color: var(--muted);
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.copy-source {
  display: inline-flex;
  align-items: center;
  align-self: stretch;
  justify-content: center;
  gap: 5px;
  flex: none;
  min-width: 76px;
  margin-left: auto;
  padding: 7px 12px;
  border: 0;
  border-left: 1px solid var(--border);
  border-radius: 0;
  background: transparent;
  color: var(--muted);
  font-size: 12px;
  cursor: pointer;
}
.copy-source:hover {
  background: var(--primary-soft);
  color: var(--primary);
}
.copy-source:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: -2px;
}
.copy-source svg {
  width: 15px;
  height: 15px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.5;
}
.source-code pre {
  margin: 0;
  max-height: 480px;
  overflow: auto;
  border: 0;
  border-radius: 0;
  background: #ffffff;
}
:root[data-theme='dark'] .source-code pre {
  background: #0d1117;
}
@media (prefers-color-scheme: dark) {
  :root:not([data-theme='light']) .source-code pre {
    background: #0d1117;
  }
}
.source-code code {
  width: max-content;
  min-width: 100%;
  white-space: pre;
  tab-size: 4;
}
</style>
