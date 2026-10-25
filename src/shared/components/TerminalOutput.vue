<script setup lang="ts">
import { computed } from 'vue'
import { ansiSpans } from '../terminal/ansi'
const props = defineProps<{ text: string }>()
const spans = computed(() => ansiSpans(props.text))
</script>

<template>
  <pre class="terminal-output mono"><span v-for="(span, index) in spans" :key="index" :style="span.style">{{ span.text }}</span></pre>
</template>

<style scoped>
.terminal-output {
  --ansi-0: #1d2737;
  --ansi-1: #b42318;
  --ansi-2: #26703a;
  --ansi-3: #875d0b;
  --ansi-4: #235cc0;
  --ansi-5: #92369e;
  --ansi-6: #08787c;
  --ansi-7: #516173;
  --ansi-8: #6a7482;
  --ansi-9: #cf2934;
  --ansi-10: #23804a;
  --ansi-11: #986800;
  --ansi-12: #3165d6;
  --ansi-13: #a536a1;
  --ansi-14: #087a98;
  --ansi-15: #243248;
  margin: 12px 0;
  max-height: 420px;
  overflow: auto;
  white-space: pre;
  overflow-wrap: normal;
  tab-size: 8;
  line-height: 1.65;
  color: var(--text);
  background: var(--surface-muted);
  padding: 16px;
  border-radius: 6px;
}
:root[data-theme='dark'] .terminal-output {
  --ansi-0: #b1bfd0;
  --ansi-1: #ff8987;
  --ansi-2: #84d99b;
  --ansi-3: #e4c276;
  --ansi-4: #8bb8ff;
  --ansi-5: #e49ae8;
  --ansi-6: #77d5da;
  --ansi-7: #d5dde9;
  --ansi-8: #9eafc3;
  --ansi-9: #ff9b9b;
  --ansi-10: #a1e9b3;
  --ansi-11: #f3d78d;
  --ansi-12: #a5c5ff;
  --ansi-13: #eeb1f0;
  --ansi-14: #a0e4ef;
  --ansi-15: #fff;
}
</style>
