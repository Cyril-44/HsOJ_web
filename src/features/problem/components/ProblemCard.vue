<script setup lang="ts">
import type { ProblemSummary } from '../types'
defineProps<{ problem: ProblemSummary }>()
</script>
<template>
  <article class="card">
    <h3>{{ problem.currentRevision.locales[0]?.title ?? problem.slug }}</h3>
    <small>{{ problem.bank.displayName }} ·
      {{ problem.currentRevision.visibility }}</small>
  </article>
</template>
