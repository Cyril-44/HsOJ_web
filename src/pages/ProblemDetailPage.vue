<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import MarkdownRenderer from '../shared/components/MarkdownRenderer.vue'
import { problemApi } from '../features/problem/api'
import type { Problem } from '../features/problem/types'

const route = useRoute()
const problem = ref<Problem | null>(null)
const isLoading = ref(true)
const hasError = ref(false)
const slug = computed(() => String(route.params.slug))

async function loadProblem() {
  isLoading.value = true
  hasError.value = false
  try {
    const problems = await problemApi.list()
    problem.value = problems.find((item) => item.slug === slug.value || item.id === slug.value) ?? null
    hasError.value = problem.value === null
  } catch {
    hasError.value = true
  } finally {
    isLoading.value = false
  }
}

onMounted(loadProblem)
</script>
<template>
  <section class="page">
    <RouterLink class="back-link" to="/problems">← {{ $t('problem.list') }}</RouterLink>
    <div v-if="isLoading" class="card status-card">{{ $t('common.loading') }}</div>
    <div v-else-if="hasError" class="card status-card">
      <p class="error-message">{{ $t('problem.notFound') }}</p>
      <button class="primary" type="button" @click="loadProblem">{{ $t('common.retry') }}</button>
    </div>
    <article v-else-if="problem" class="card problem-detail">
      <div class="problem-card__top">
        <div><p class="eyebrow">{{ $t('problem.detail') }}</p><h1>{{ problem.title }}</h1></div>
        <span v-if="problem.difficulty" class="difficulty">{{ problem.difficulty }}</span>
      </div>
      <MarkdownRenderer :source="problem.statement ?? problem.description ?? $t('problem.noStatement')" />
      <div v-if="problem.input || problem.output" class="problem-io">
        <h2 v-if="problem.input">{{ $t('problem.input') }}</h2>
        <MarkdownRenderer v-if="problem.input" :source="problem.input" />
        <h2 v-if="problem.output">{{ $t('problem.output') }}</h2>
        <MarkdownRenderer v-if="problem.output" :source="problem.output" />
      </div>
    </article>
  </section>
</template>
