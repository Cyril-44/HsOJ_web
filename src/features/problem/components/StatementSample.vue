<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { StatementSample } from '../types'
import MarkdownEditor from '../../../shared/components/MarkdownEditor.vue'
import MarkdownRenderer from '../../../shared/components/MarkdownRenderer.vue'
import { copyText } from '../../../shared/clipboard/clipboard'
import { notify } from '../../../shared/notifications/notifications'
import type { AttachmentScope } from '../../../shared/files/attachment-scope'
defineProps<{ editing?: boolean; attachmentScope?: AttachmentScope }>()
const sample = defineModel<StatementSample>('sample', { required: true })

const { t } = useI18n()
const copying = ref<'input' | 'output' | null>(null)
const copiedKind = ref<'input' | 'output' | null>(null)
let copiedTimer: ReturnType<typeof setTimeout> | undefined

onBeforeUnmount(() => clearTimeout(copiedTimer))

async function copySample(kind: 'input' | 'output') {
  copying.value = kind
  try {
    const ok = await copyText(
      (kind === 'input' ? sample.value.input : sample.value.output) ?? '',
    )
    if (ok) {
      copiedKind.value = kind
      clearTimeout(copiedTimer)
      copiedTimer = setTimeout(() => {
        copiedKind.value = null
      }, 1800)
      notify(t('statement.copied'), 'success')
    } else notify(t('statement.copyFailed'), 'error')
  } finally {
    copying.value = null
  }
}
</script>
<template>
  <div class="statement-sample">
    <template v-if="editing">
      <label
        >{{ $t('statement.sampleInput')
        }}<textarea v-model="sample.input" rows="4" spellcheck="false" />
      </label>
      <label
        >{{ $t('statement.sampleOutput')
        }}<textarea v-model="sample.output" rows="4" spellcheck="false" />
      </label>
      <div class="sample-explanation">
        <label>{{ $t('statement.explanation') }}</label
        ><MarkdownEditor
          v-model="sample.explanation"
          height="180px"
          :attachment-scope="attachmentScope"
        />
      </div>
    </template>
    <template v-else>
      <div
        v-for="kind in (['input', 'output'] as const)"
        :key="kind"
        class="sample-block"
      >
        <div class="sample-head">
          <h3>
            {{
              kind === 'input'
                ? $t('statement.sampleInput')
                : $t('statement.sampleOutput')
            }}
          </h3>
          <button
            type="button"
            class="sample-copy-btn"
            :class="{ 'is-copied': copiedKind === kind }"
            :disabled="copying !== null"
            :title="$t('statement.copy')"
            :aria-label="$t('statement.copy')"
            @click="copySample(kind)"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path
                v-if="copiedKind === kind"
                class="icon-check"
                d="M5.5 12.5 10 17l8.5-9.5"
              />
              <template v-else>
                <g class="icon-outline">
                  <rect x="8.5" y="8.5" width="12" height="12" rx="2.5" />
                  <path
                    d="M16 8.5V6.5a3 3 0 0 0-3-3H6.5a3 3 0 0 0-3 3V13a3 3 0 0 0 3 3h2"
                  />
                </g>
                <g class="icon-filled">
                  <rect x="8.5" y="8.5" width="12" height="12" rx="2.5" />
                  <path
                    d="M6.5 3.5h6.5a3 3 0 0 1 3 3v.25H11A4.25 4.25 0 0 0 6.75 11v5H6.5a3 3 0 0 1-3-3V6.5a3 3 0 0 1 3-3Z"
                  />
                </g>
              </template>
            </svg>
          </button>
        </div>
        <pre>{{ kind === 'input' ? sample.input : sample.output }}</pre>
      </div>
      <div v-if="sample.explanation" class="sample-explanation">
        <MarkdownRenderer
          :source="sample.explanation"
          :attachment-scope="attachmentScope"
        />
      </div>
    </template>
  </div>
</template>
<style scoped>
.statement-sample {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 1rem;
}
.sample-explanation {
  grid-column: 1 / -1;
}
pre,
textarea {
  white-space: pre;
  overflow: auto;
  tab-size: 4;
  font-family: monospace;
}
pre {
  margin: 0;
  min-height: 2.5em;
  padding: 0.5rem 0.75rem;
  border-radius: 6px;
  background: var(--surface-muted, #8881);
}
.sample-block {
  min-width: 0;
}
/* 标题与复制按钮同一行：标题在左，按钮紧贴其右侧同行基线。 */
.sample-head {
  display: flex;
  align-items: center;
  gap: 8px;
  /* 代码框紧挨标题：压缩标题默认外边距。 */
  margin-bottom: 4px;
}
.sample-head h3 {
  flex: 1;
  min-width: 0;
  margin: 0;
  line-height: 1.3;
}
.sample-copy-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 24px;
  height: 24px;
  min-height: 0;
  padding: 3px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  box-shadow: none;
  color: var(--muted);
  cursor: pointer;
  transition: color 160ms ease;
}
.sample-copy-btn svg {
  display: block;
  width: 17px;
  height: 17px;
  overflow: visible;
  pointer-events: none;
  transition:
    transform 160ms ease,
    filter 160ms ease;
}
.sample-copy-btn .icon-outline {
  fill: none;
  stroke: currentColor;
  stroke-width: 1.75;
  stroke-linecap: round;
  stroke-linejoin: round;
  opacity: 1;
  transition: opacity 160ms ease;
}
.sample-copy-btn .icon-filled {
  fill: currentColor;
  stroke: none;
  opacity: 0;
  transition: opacity 160ms ease;
}
.sample-copy-btn .icon-check {
  fill: none;
  stroke: currentColor;
  stroke-width: 2.1;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.sample-copy-btn:hover:not(:disabled),
.sample-copy-btn:focus-visible:not(:disabled) {
  border: 0;
  background: transparent;
  color: var(--primary);
}
.sample-copy-btn:hover:not(:disabled) svg,
.sample-copy-btn:focus-visible:not(:disabled) svg {
  transform: scale(1.06);
  filter: drop-shadow(0 0 4px color-mix(in srgb, var(--primary) 38%, transparent));
}
.sample-copy-btn:hover:not(:disabled) .icon-outline,
.sample-copy-btn:focus-visible:not(:disabled) .icon-outline {
  opacity: 0;
}
.sample-copy-btn:hover:not(:disabled) .icon-filled,
.sample-copy-btn:focus-visible:not(:disabled) .icon-filled {
  opacity: 1;
}
.sample-copy-btn.is-copied,
.sample-copy-btn.is-copied:hover:not(:disabled),
.sample-copy-btn.is-copied:focus-visible:not(:disabled) {
  color: #16a34a;
}
:root[data-theme='dark'] .sample-copy-btn.is-copied,
:root[data-theme='dark'] .sample-copy-btn.is-copied:hover:not(:disabled),
:root[data-theme='dark']
  .sample-copy-btn.is-copied:focus-visible:not(:disabled) {
  color: #4ade80;
}
@media (prefers-color-scheme: dark) {
  :root:not([data-theme='light']) .sample-copy-btn.is-copied,
  :root:not([data-theme='light'])
    .sample-copy-btn.is-copied:hover:not(:disabled),
  :root:not([data-theme='light'])
    .sample-copy-btn.is-copied:focus-visible:not(:disabled) {
    color: #4ade80;
  }
}
.sample-copy-btn:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: 2px;
}
.sample-copy-btn:disabled {
  opacity: 0.45;
  cursor: default;
}
@media (max-width: 650px) {
  .statement-sample {
    grid-template-columns: minmax(0, 1fr);
  }
}
@media (prefers-reduced-motion: reduce) {
  .sample-copy-btn,
  .sample-copy-btn svg,
  .sample-copy-btn .icon-outline,
  .sample-copy-btn .icon-filled {
    transition: none;
  }
  .sample-copy-btn:hover:not(:disabled) svg,
  .sample-copy-btn:focus-visible:not(:disabled) svg {
    transform: none;
  }
}
</style>
