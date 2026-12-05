<script setup lang="ts">
import { contestProblemPath, virtualContestPath } from '../rules'
import type { ContestRules } from '../types'
defineProps<{
  contest: ContestRules
  activeLabel: string
  virtualId?: string
  path: (value: string) => string
}>()
</script>

<template>
  <nav
    class="card contest-problem-navigation"
    :aria-label="$t('contest.otherProblems')"
  >
    <RouterLink
      class="contest-return"
      :to="{
        path: path(
          virtualId
            ? virtualContestPath(contest.id, virtualId)
            : `/contests/${contest.id}`,
        ),
        query: { tab: 'problems' },
      }"
      >{{ contest.name }}</RouterLink
    >
    <h2>{{ $t('contest.otherProblems') }}</h2>
    <RouterLink
      v-for="item in contest.problems"
      :key="item.label"
      :to="path(contestProblemPath(contest.id, item.label, false, virtualId))"
      :class="{ active: item.label === activeLabel }"
      :aria-current="item.label === activeLabel ? 'page' : undefined"
    >
      <strong>{{ item.label }}</strong
      ><span>{{ item.problemSlug }}</span>
    </RouterLink>
  </nav>
</template>

<style scoped>
.contest-problem-navigation {
  display: grid;
  gap: 4px;
  padding: 16px;
}
.contest-problem-navigation h2 {
  margin: 10px 0 6px;
  font-size: 1rem;
}
.contest-problem-navigation > a {
  display: flex;
  gap: 12px;
  padding: 9px 10px;
  border-radius: 4px;
  color: var(--text);
  text-decoration: none;
  overflow-wrap: anywhere;
}
.contest-problem-navigation > a.active {
  color: var(--primary);
  background: color-mix(in srgb, var(--primary) 12%, transparent);
}
.contest-problem-navigation > a:not(.active):hover:not(:focus-visible) {
  background: var(--primary-soft-hover);
}
.contest-problem-navigation .contest-return {
  padding: 0;
  color: var(--primary);
}
</style>
