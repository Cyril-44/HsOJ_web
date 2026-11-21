<script setup lang="ts">
import { computed } from 'vue'
import type { ProblemBase } from '../types'

const props = defineProps<{ summary?: ProblemBase['accessSummary'] }>()
const teamCount = computed(() => props.summary?.teams?.length ?? 0)
</script>
<template>
  <span
    v-if="summary"
    class="access-summary"
    :title="summary.hasDenials ? $t('problemScope.denials') : ''"
    ><span v-if="summary.sitewide">{{ $t('problemScope.public') }}</span
    ><template v-else
      ><span v-if="teamCount"
        >{{ $t('problemScope.domain') }} ×{{ teamCount }}</span
      ><span v-if="summary.userCount"
        >{{ $t('problemScope.users') }} ×{{ summary.userCount }}</span
      ><span v-if="!teamCount && !summary.userCount">{{
        $t('problemScope.private')
      }}</span></template
    ><small v-if="summary.hasDenials">ⓘ</small></span
  >
</template>
<style scoped>
.access-summary {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 4px;
  color: var(--primary);
  font-size: 12px;
}
.access-summary > span {
  padding: 2px 6px;
  border-radius: 4px;
  background: var(--primary-soft);
}
</style>
