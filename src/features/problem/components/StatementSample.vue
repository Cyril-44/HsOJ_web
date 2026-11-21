<script setup lang="ts">
import { ref } from 'vue'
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

async function copySample(kind: 'input' | 'output') {
  copying.value = kind
  try {
    const ok = await copyText(
      (kind === 'input' ? sample.value.input : sample.value.output) ?? '',
    )
    if (ok) notify(t('statement.copied'), 'success')
    else notify(t('statement.copyFailed'), 'error')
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
      <div class="sample-block">
        <div class="sample-head">
          <h3>{{ $t('statement.sampleInput') }}</h3>
          <button
            type="button"
            class="small-button"
            :disabled="copying !== null"
            :title="$t('statement.copy')"
            :aria-label="$t('statement.copy')"
            @click="copySample('input')"
          >
            ⧉
          </button>
        </div>
        <pre>{{ sample.input }}</pre>
      </div>
      <div class="sample-block">
        <div class="sample-head">
          <h3>{{ $t('statement.sampleOutput') }}</h3>
          <button
            type="button"
            class="small-button"
            :disabled="copying !== null"
            :title="$t('statement.copy')"
            :aria-label="$t('statement.copy')"
            @click="copySample('output')"
          >
            ⧉
          </button>
        </div>
        <pre>{{ sample.output }}</pre>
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
  min-height: 2.5em;
  padding: 0.5rem 0.75rem;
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
}
.sample-head .small-button {
  flex: none;
  padding: 2px 10px;
}
@media (max-width: 650px) {
  .statement-sample {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
