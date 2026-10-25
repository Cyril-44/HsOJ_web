<script setup lang="ts">
import { computed } from 'vue'
import { formatScore } from '../../../shared/format/score'
import type { TestdataGroupSummary } from '../testdata-workspace'

const props = defineProps<{ groups: TestdataGroupSummary[] }>()
const total = computed(() =>
  props.groups.reduce((sum, group) => sum + group.score, 0),
)
</script>

<template>
  <div class="testdata-score-summary">
    <p>{{ $t('submission.totalScore') }}: {{ formatScore(total) }} pts</p>
    <div
      v-for="(group, index) in groups"
      :key="index"
      class="score-preview-group"
    >
      <strong>{{ group.name || `#${index + 1}` }}</strong>
      <span>{{ formatScore(group.score) }} pts</span>
      <span class="muted"
        >{{ group.scoringType === 'group_min' ? 'Min' : 'Sum' }} ·
        {{ $t('testdataWorkspace.count', { n: group.caseCount }) }}</span
      >
      <small v-if="group.dependencyGroupNames?.length" class="muted">
        {{ $t('testdataWorkspace.deps') }}:
        {{ group.dependencyGroupNames.join('、') }}
      </small>
    </div>
  </div>
</template>

<style scoped>
.testdata-score-summary {
  min-width: 230px;
}
.score-preview-group {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 8px 16px;
  padding: 8px 0;
  border-bottom: 1px solid var(--border);
}
.score-preview-group small {
  flex-basis: 100%;
}
</style>
