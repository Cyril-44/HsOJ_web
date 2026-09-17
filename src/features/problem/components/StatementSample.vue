<script setup lang="ts">
import type { StatementSample } from '../types'
import MarkdownEditor from '../../../shared/components/MarkdownEditor.vue'
import MarkdownRenderer from '../../../shared/components/MarkdownRenderer.vue'
defineProps<{ editing?: boolean }>()
const sample = defineModel<StatementSample>('sample', { required: true })
</script>
<template>
  <div class="statement-sample">
    <template v-if="editing">
      <label>{{ $t('statement.sampleInput')
      }}<textarea
        v-model="sample.input"
        rows="4"
        spellcheck="false"
      />
      </label>
      <label>{{ $t('statement.sampleOutput')
      }}<textarea
        v-model="sample.output"
        rows="4"
        spellcheck="false"
      />
      </label>
      <div class="sample-explanation">
        <label>{{ $t('statement.explanation') }}</label><MarkdownEditor
          v-model="sample.explanation"
          height="180px"
        />
      </div>
    </template>
    <template v-else>
      <div>
        <h3>{{ $t('statement.sampleInput') }}</h3>
        <pre>{{ sample.input }}</pre>
      </div>
      <div>
        <h3>{{ $t('statement.sampleOutput') }}</h3>
        <pre>{{ sample.output }}</pre>
      </div>
      <div
        v-if="sample.explanation"
        class="sample-explanation"
      >
        <MarkdownRenderer :source="sample.explanation" />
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
  padding: 0.75rem;
  background: var(--surface-muted, #8881);
}
@media (max-width: 650px) {
  .statement-sample {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
