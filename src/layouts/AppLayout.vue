<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink, RouterView, useRouter } from 'vue-router'
import { useAuthStore } from '../features/auth/stores/auth'
import LanguageSwitcher from '../shared/components/LanguageSwitcher.vue'
import { useNavigation } from '../shared/navigation/useNavigation'
import { useTheme } from '../shared/theme/useTheme'

const auth = useAuthStore()
const navigationLinks = computed(() => {
  const base: [string, string][] = [
    ['nav.home', '/home'],
    ['nav.problems', '/problems'],
    ['nav.submissions', '/submissions'],
    ['nav.teams', '/teams'],
    ['nav.workspace', '/workspace'],
    ['nav.settings', '/settings'],
  ]
  return auth.user?.role === 'admin' ? [...base, ['nav.admin', '/admin']] : base
})
const router = useRouter()
const {
  mode,
  collapsed,
  pinned,
  drawerOpen,
  setMode,
  toggleCollapsed,
  setPinned,
  toggleDrawer,
} = useNavigation()
const { isDark, cycleTheme } = useTheme()
const isSidebarMode = computed(() => mode.value === 'side')
const isPinned = computed(() => pinned.value)
const isDrawerVisible = computed(
  () => isSidebarMode.value && (isPinned.value || drawerOpen.value),
)

function returnToTopNavigation() {
  setMode('top')
}

async function logout() {
  await auth.logout()
  await router.push('/home')
}
</script>
<template>
  <div
    class="app-shell"
    :class="[
      `navigation-${mode}`,
      {
        'navigation-collapsed': collapsed,
        'navigation-pinned': isPinned,
        'drawer-open': drawerOpen,
      },
    ]"
  >
    <header class="topbar">
      <RouterLink
        v-if="mode === 'top'"
        class="brand"
        to="/home"
      >
        {{ $t('common.appName') }}
      </RouterLink>
      <button
        v-if="mode === 'side' && !isPinned"
        class="icon-button drawer-trigger"
        type="button"
        :title="$t('nav.openSidebar')"
        :aria-label="$t('nav.openSidebar')"
        @click="toggleDrawer"
      >
        <span aria-hidden="true">☰</span>
      </button>
      <nav
        v-if="mode === 'top'"
        class="top-navigation"
        :aria-label="$t('nav.primary')"
      >
        <RouterLink
          v-for="[label, path] in navigationLinks"
          :key="path"
          :to="path"
        >
          {{ $t(label) }}
        </RouterLink>
      </nav>
      <div class="toolbar">
        <button
          class="icon-button"
          type="button"
          :aria-label="$t('common.toggleTheme')"
          @click="cycleTheme"
        >
          <span aria-hidden="true">{{ isDark ? '☀' : '☾' }}</span>
          <span class="sr-only">{{ $t('common.toggleTheme') }}</span>
        </button>
        <button
          v-if="mode === 'top'"
          class="icon-button"
          type="button"
          :title="$t('nav.sideMode')"
          :aria-label="$t('nav.sideMode')"
          @click="setMode('side')"
        >
          <span aria-hidden="true">☷</span>
        </button>
        <LanguageSwitcher />
        <RouterLink
          v-if="!auth.isAuthenticated"
          class="login-link"
          to="/login"
        >
          {{ $t('common.login') }}
        </RouterLink>
        <div
          v-else
          class="user-menu"
        >
          <RouterLink
            class="user-avatar"
            :to="`/users/${auth.user?.id ?? ''}/profile`"
            :aria-label="auth.user?.displayName"
          >
            {{ (auth.user?.displayName ?? '?').slice(0, 1).toUpperCase() }}
          </RouterLink>
          <span class="user-name">{{ auth.user?.displayName }}</span>
          <button
            class="logout-button"
            type="button"
            @click="logout"
          >
            {{ $t('common.logout') }}
          </button>
        </div>
      </div>
    </header>
    <Transition name="sidebar-fade">
      <button
        v-if="mode === 'side' && !isPinned && isDrawerVisible"
        class="sidebar-overlay"
        type="button"
        :aria-label="$t('nav.closeSidebar')"
        @click="toggleDrawer"
      />
    </Transition>
    <Transition name="sidebar-slide">
      <aside
        v-if="isDrawerVisible"
        class="side-navigation"
      >
        <div class="sidebar-header">
          <button
            class="icon-button"
            type="button"
            :title="$t('nav.topMode')"
            :aria-label="$t('nav.topMode')"
            @click="returnToTopNavigation"
          >
            <span aria-hidden="true">‹</span>
          </button>
          <RouterLink
            class="sidebar-brand"
            to="/home"
          >
            {{ $t('common.appName') }}
          </RouterLink>
          <button
            class="icon-button"
            type="button"
            :title="isPinned ? $t('nav.unpin') : $t('nav.pin')"
            :aria-label="isPinned ? $t('nav.unpin') : $t('nav.pin')"
            @click="setPinned(!isPinned)"
          >
            <span aria-hidden="true">{{ isPinned ? '📌' : '⌖' }}</span>
          </button>
        </div>
        <div class="sidebar-tools">
          <button
            class="collapse-button"
            type="button"
            :title="collapsed ? $t('nav.expand') : $t('nav.collapse')"
            :aria-label="collapsed ? $t('nav.expand') : $t('nav.collapse')"
            @click="toggleCollapsed"
          >
            <span aria-hidden="true">{{ collapsed ? '›' : '‹' }}</span>
            <span v-if="!collapsed">{{ $t('nav.collapse') }}</span>
          </button>
          <button
            v-if="!isPinned"
            class="collapse-button"
            type="button"
            :title="$t('nav.closeSidebar')"
            :aria-label="$t('nav.closeSidebar')"
            @click="toggleDrawer"
          >
            <span aria-hidden="true">×</span>
            <span v-if="!collapsed">{{ $t('nav.closeSidebar') }}</span>
          </button>
        </div>
        <nav :aria-label="$t('nav.primary')">
          <RouterLink
            v-for="[label, path] in navigationLinks"
            :key="path"
            :to="path"
          >
            <span
              aria-hidden="true"
              class="nav-glyph"
            >•</span>
            <span v-if="!collapsed">{{ $t(label) }}</span>
          </RouterLink>
        </nav>
      </aside>
    </Transition>
    <main class="content">
      <RouterView />
    </main>
  </div>
</template>
