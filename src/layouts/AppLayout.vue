<script setup lang="ts">
import { RouterLink, RouterView } from 'vue-router'
import LanguageSwitcher from '../shared/components/LanguageSwitcher.vue'
const links = [
  ['nav.home', '/home'], ['nav.problems', '/problems'], ['nav.submissions', '/submissions'],
  ['nav.contests', '/contests'], ['nav.articles', '/articles'], ['nav.discussions', '/discussions'],
  ['nav.chat', '/chat'], ['nav.workspace', '/workspace/drive'], ['nav.teams', '/teams'],
] as const
</script>
<template>
  <div class="app-shell">
    <header class="topbar"><strong>{{ $t('common.appName') }}</strong><nav><RouterLink v-for="[label, path] in links" :key="path" :to="path">{{ $t(label) }}</RouterLink></nav><LanguageSwitcher /></header>
    <main class="content"><RouterView /></main>
  </div>
</template>
