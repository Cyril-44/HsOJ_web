<script setup lang="ts">
import { computed } from 'vue'
import type { LocalizedContent } from '../types'
import MarkdownRenderer from '../../../shared/components/MarkdownRenderer.vue'
import StatementPdf from './StatementPdf.vue'
import StatementSample from './StatementSample.vue'
import type { AttachmentScope } from '../../../shared/files/attachment-scope'
const props = defineProps<{
  content: LocalizedContent
  attachmentScope?: AttachmentScope
}>()
const needsHeader = computed(
  () =>
    props.content.statementMode === 'markdown' ||
    props.content.statementMode === 'pdf' ||
    (props.content.statementMode === 'custom' &&
      !props.content.sections?.length),
)
</script>
<template>
  <div class="statement-body">
    <div
      v-if="needsHeader && $slots['header-actions']"
      class="statement-section-header"
    >
      <h2>{{ $t('problem.statement') }}</h2>
      <slot name="header-actions" />
    </div>
    <template
      v-if="!content.statementMode || content.statementMode === 'standard'"
    >
      <div v-if="$slots['header-actions']" class="statement-section-header">
        <h2>{{ $t('problem.statement') }}</h2>
        <slot name="header-actions" />
      </div>
      <h2 v-else>
        {{ $t('problem.statement') }}
      </h2>
      <MarkdownRenderer
        :source="content.statement ?? ''"
        :attachment-scope="attachmentScope"
      />
      <h2>{{ $t('problem.input') }}</h2>
      <MarkdownRenderer
        :source="content.inputSpec ?? ''"
        :attachment-scope="attachmentScope"
      />
      <h2>{{ $t('problem.output') }}</h2>
      <MarkdownRenderer
        :source="content.outputSpec ?? ''"
        :attachment-scope="attachmentScope"
      />
      <h2 v-if="content.samples?.length">
        {{ $t('statement.samples') }}
      </h2>
      <section v-for="(sample, index) in content.samples ?? []" :key="index">
        <h3>{{ $t('statement.sampleNumber', { n: index + 1 }) }}</h3>
        <StatementSample :sample="sample" :attachment-scope="attachmentScope" />
      </section>
      <h2>{{ $t('statement.constraints') }}</h2>
      <MarkdownRenderer
        :source="content.constraints ?? ''"
        :attachment-scope="attachmentScope"
      />
    </template>
    <MarkdownRenderer
      v-else-if="content.statementMode === 'markdown'"
      :source="content.statement ?? ''"
      :attachment-scope="attachmentScope"
    />
    <StatementPdf
      v-else-if="content.statementMode === 'pdf'"
      :file-id="content.pdfFileId ?? ''"
      :attachment-scope="attachmentScope"
    />
    <template v-else-if="content.statementMode === 'custom'">
      <section v-for="(section, index) in content.sections ?? []" :key="index">
        <div
          v-if="index === 0 && $slots['header-actions']"
          class="statement-section-header"
        >
          <h2>{{ section.title || $t('problem.statement') }}</h2>
          <slot name="header-actions" />
        </div>
        <h2 v-else-if="section.title">
          {{ section.title }}
        </h2>
        <MarkdownRenderer
          v-if="section.type === 'markdown'"
          :source="section.markdown ?? ''"
          :attachment-scope="attachmentScope"
        />
        <StatementPdf
          v-else-if="section.type === 'pdf'"
          :file-id="section.pdfFileId"
          :attachment-scope="attachmentScope"
        />
        <StatementSample
          v-else
          :sample="section.sample"
          :attachment-scope="attachmentScope"
        />
      </section>
    </template>
  </div>
</template>

<style scoped>
.statement-section-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 1.25rem;
}
.statement-section-header h2 {
  min-width: 0;
  margin: 0;
  overflow-wrap: anywhere;
}
</style>
