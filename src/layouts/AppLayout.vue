<script setup lang="ts">
import { RouterLink, RouterView } from 'vue-router'
import { useAuthStore } from '../features/auth/stores/auth'
import LanguageSwitcher from '../shared/components/LanguageSwitcher.vue'
import { useNavigation } from '../shared/navigation/useNavigation'
import { useTheme } from '../shared/theme/useTheme'

const links = [
  ['nav.home', '/home'], ['nav.problems', '/problems'], ['nav.submissions', '/submissions'],
  ['nav.contests', '/contests'], ['nav.articles', '/articles'], ['nav.discussions', '/discussions'],
  ['nav.chat', '/chat'], ['nav.workspace', '/workspace/drive'], ['nav.teams', '/teams'],
] as const
const { mode, collapsed, setMode, toggleCollapsed } = useNavigation()
const { isDark, cycleTheme } = useTheme()
const auth = useAuthStore()
</script>
<template>
  <div class="app-shell" :class="[`navigation-${mode}`, { 'navigation-collapsed': collapsed }]">
    <header class="topbar">
      <RouterLink class="brand" to="/home">{{ $t('common.appName') }}</RouterLink>
      <nav v-if="mode === 'top'" class="top-navigation" :aria-label="$t('nav.primary')">
        <RouterLink v-for="[label, path] in links" :key="path" :to="path">{{ $t(label) }}</RouterLink>
      </nav>
      <div class="toolbar">
        <button class="icon-button" type="button" :aria-label="$t('common.toggleTheme')" @click="cycleTheme">
          <span aria-hidden="true">{{ isDark ? '☀' : '☾' }}</span>
          <span class="sr-only">{{ $t('common.toggleTheme') }}</span>
        </button>
        <button class="mode-button" type="button" @click="setMode(mode === 'top' ? 'side' : 'top')">
          {{ mode === 'top' ? $t('nav.sideMode') : $t('nav.topMode') }}
        </button>
        <LanguageSwitcher />
        <RouterLink v-if="!auth.isAuthenticated" class="login-link" to="/login">
          {{ $t('common.login') }}
        </RouterLink>
        <div v-else class="user-menu">
          <span class="user-avatar" aria-hidden="true">{{ (auth.user?.displayName ?? '?').slice(0, 1).toUpperCase() }}</span>
          <span class="user-name">{{ auth.user?.displayName }}</span>
          <button class="logout-button" type="button" @click="auth.logout">{{ $t('common.logout') }}</button>
        </div>
      </div>
    </header>
    <aside v-if="mode === 'side'" class="side-navigation">
      <button class="collapse-button" type="button" :aria-label="collapsed ? $t('nav.expand') : $t('nav.collapse')" @click="toggleCollapsed">
        <span aria-hidden="true">{{ collapsed ? '›' : '‹' }}</span>
        <span v-if="!collapsed">{{ $t('nav.collapse') }}</span>
      </button>
      <nav :aria-label="$t('nav.primary')">
        <RouterLink v-for="[label, path] in links" :key="path" :to="path">
          <span aria-hidden="true" class="nav-glyph">•</span>
          <span v-if="!collapsed">{{ $t(label) }}</span>
        </RouterLink>
      </nav>
    </aside>
    <main class="content"><RouterView /></main>
  </div>
</template>
