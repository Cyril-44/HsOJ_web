<script setup lang="ts">
import type { LocalizedContent } from '../types'
import MarkdownRenderer from '../../../shared/components/MarkdownRenderer.vue'
import StatementPdf from './StatementPdf.vue'
import StatementSample from './StatementSample.vue'
defineProps<{ content: LocalizedContent }>()
</script>
<template>
  <div class="statement-body">
    <template
      v-if="!content.statementMode || content.statementMode === 'standard'"
    >
      <h2>{{ $t('problem.statement') }}</h2>
      <MarkdownRenderer :source="content.statement ?? ''" />
      <h2>{{ $t('problem.input') }}</h2>
      <MarkdownRenderer :source="content.inputSpec ?? ''" />
      <h2>{{ $t('problem.output') }}</h2>
      <MarkdownRenderer :source="content.outputSpec ?? ''" />
      <h2 v-if="content.samples?.length">
        {{ $t('statement.samples') }}
      </h2>
      <section
        v-for="(sample, index) in content.samples ?? []"
        :key="index"
      >
        <h3>{{ $t('statement.sampleNumber', { n: index + 1 }) }}</h3>
        <StatementSample :sample="sample" />
      </section>
      <h2>{{ $t('statement.constraints') }}</h2>
      <MarkdownRenderer :source="content.constraints ?? ''" />
    </template>
    <MarkdownRenderer
      v-else-if="content.statementMode === 'markdown'"
      :source="content.statement ?? ''"
    />
    <StatementPdf
      v-else-if="content.statementMode === 'pdf'"
      :file-id="content.pdfFileId ?? ''"
    />
    <template v-else-if="content.statementMode === 'custom'">
      <section
        v-for="(section, index) in content.sections ?? []"
        :key="index"
      >
        <h2 v-if="section.title">
          {{ section.title }}
        </h2>
        <MarkdownRenderer
          v-if="section.type === 'markdown'"
          :source="section.markdown ?? ''"
        />
        <StatementPdf
          v-else-if="section.type === 'pdf'"
          :file-id="section.pdfFileId"
        />
        <StatementSample
          v-else
          :sample="section.sample"
        />
      </section>
    </template>
  </div>
</template>
