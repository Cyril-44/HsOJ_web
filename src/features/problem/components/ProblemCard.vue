<script setup lang="ts">
import { selectContent } from '../statement'
import { useLocale } from '../../../shared/i18n/useLocale'
const { locale } = useLocale()
import type { ProblemSummary } from '../types'
defineProps<{ problem: ProblemSummary }>()
</script>
<template>
  <article class="card">
    <h3>{{ selectContent(problem.currentRevision.locales, locale)?.title ?? problem.slug }}</h3>
    <small>{{ problem.bank.displayName }} ·
      {{ problem.currentRevision.visibility }}</small>
  </article>
</template>
