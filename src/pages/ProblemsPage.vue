<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { problemApi } from '../features/problem/api'
import type { Problem } from '../features/problem/types'

const problems = ref<Problem[]>([])
const isLoading = ref(true)
const hasError = ref(false)

async function loadProblems() {
  isLoading.value = true
  hasError.value = false
  try {
    problems.value = await problemApi.list()
  } catch {
    hasError.value = true
  } finally {
    isLoading.value = false
  }
}

onMounted(loadProblems)
</script>
<template>
  <section class="page">
    <div class="page-heading">
      <div>
        <p class="eyebrow">{{ $t('problem.title') }}</p>
        <h1>{{ $t('problem.list') }}</h1>
      </div>
    </div>
    <div v-if="isLoading" class="card status-card">{{ $t('common.loading') }}</div>
    <div v-else-if="hasError" class="card status-card">
      <p class="error-message">{{ $t('common.error') }}</p>
      <button class="primary" type="button" @click="loadProblems">{{ $t('common.retry') }}</button>
    </div>
    <div v-else-if="problems.length === 0" class="card status-card">{{ $t('problem.noProblems') }}</div>
    <div v-else class="problem-grid">
      <RouterLink v-for="problem in problems" :key="problem.id" class="problem-card" :to="`/problems/${problem.slug}`">
        <div class="problem-card__top">
          <h2>{{ problem.title }}</h2>
          <span v-if="problem.difficulty" class="difficulty">{{ problem.difficulty }}</span>
        </div>
        <p>{{ problem.description ?? problem.statement ?? $t('problem.noStatement') }}</p>
        <span class="problem-card__link">{{ $t('common.view') }} →</span>
      </RouterLink>
    </div>
  </section>
</template>
