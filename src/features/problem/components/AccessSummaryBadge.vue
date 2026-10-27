<script setup lang="ts">
import type { ProblemBase } from '../types'
defineProps<{ summary?: ProblemBase['accessSummary'] }>()
</script>
<template>
  <span
    v-if="summary"
    class="access-summary"
    :title="summary.hasDenials ? $t('problemScope.denials') : ''"
    ><span v-if="summary.sitewide">{{ $t('problemScope.public') }}</span
    ><template v-else
      ><span v-if="summary.domains.length"
        >{{ $t('problemScope.domain') }} ×{{ summary.domains.length }}</span
      ><span v-if="summary.userCount"
        >{{ $t('problemScope.users') }} ×{{ summary.userCount }}</span
      ><span v-if="!summary.domains.length && !summary.userCount">{{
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
