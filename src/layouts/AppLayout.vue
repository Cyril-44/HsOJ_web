<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { RouterLink, RouterView, useRoute, useRouter } from 'vue-router'
import {
  NDropdown,
  type DropdownMenuProps,
  type DropdownOption,
} from 'naive-ui'
import { useI18n } from 'vue-i18n'
import { useAuthStore } from '../features/auth/stores/auth'
import LanguageSwitcher from '../shared/components/LanguageSwitcher.vue'
import IconButton from '../shared/components/IconButton.vue'
import { useNavigation } from '../shared/navigation/useNavigation'
import { useBreadcrumbs } from '../shared/navigation/useBreadcrumbs'
import { useTheme } from '../shared/theme/useTheme'
import {
  loadPersonalBackground,
  usePersonalBackground,
} from '../features/file/personal-background'
import { resourceGeneration } from '../shared/files/resources'
import { panelBackdropBlurEnabled } from '../shared/theme/panelBackdropBlur'
import FavoriteMenu from '../features/favorites/components/FavoriteMenu.vue'
import UserIdentity from '../shared/components/UserIdentity.vue'
import { ADMIN_CAPABILITIES, hasAdminCapability } from '../features/admin/capabilities'

interface NavItem {
  label: string
  path: string
  icon:
    | 'home'
    | 'problems'
    | 'problemSets'
    | 'submissions'
    | 'contests'
    | 'discussions'
    | 'blogs'
    | 'personal'
    | 'teams'
    | 'workspace'
    | 'settings'
    | 'admin'
    | 'pastebin'
}

const auth = useAuthStore()
const { t } = useI18n()
const sitePageLinks = [
  { label: 'sitePages.about', path: '/about' },
  { label: 'sitePages.termsOfService', path: '/about/terms-of-service' },
  { label: 'sitePages.privacyPolicy', path: '/about/privacy-policy' },
  { label: 'sitePages.disclaimer', path: '/about/disclaimer' },
]
const navigationLinks = computed<NavItem[]>(() => {
  const base: NavItem[] = [
    { label: 'nav.home', path: '/home', icon: 'home' },
    { label: 'nav.problems', path: '/problems', icon: 'problems' },
    { label: 'problemSet.title', path: '/problem-sets', icon: 'problemSets' },
    { label: 'nav.submissions', path: '/submissions', icon: 'submissions' },
    { label: 'nav.contests', path: '/contests', icon: 'contests' },
    { label: 'nav.discussions', path: '/discussions', icon: 'discussions' },
    { label: 'nav.blogs', path: '/blogs', icon: 'blogs' },
    { label: 'nav.pastebin', path: '/pastebin', icon: 'pastebin' },
    { label: 'nav.users', path: '/users', icon: 'personal' },
    { label: 'nav.teams', path: '/teams', icon: 'teams' },
  ]
  return Object.values(ADMIN_CAPABILITIES).some((capability) => hasAdminCapability(auth.user, capability))
    ? [...base, { label: 'nav.admin', path: '/admin', icon: 'admin' }]
    : base
})

const router = useRouter()
const route = useRoute()
const accountMenuShow = ref(false)
const { mode, drawerOpen, setMode, toggleDrawer } = useNavigation()
const breadcrumbs = useBreadcrumbs()
const { isDark, cycleTheme } = useTheme()
const personalBackground = usePersonalBackground()
const shellBackgroundStyle = computed(() => {
  const tint = isDark.value
    ? 'rgba(0, 0, 0, 0.22)'
    : 'rgba(255, 255, 255, 0.18)'
  return {
    backgroundImage: personalBackground.value
      ? `linear-gradient(${tint}, ${tint}), url("${personalBackground.value}")`
      : undefined,
  }
})

watch(
  () => `${auth.user?.id ?? ''}:${resourceGeneration.value}`,
  () => void loadPersonalBackground(auth.user?.id ?? ''),
  { immediate: true, flush: 'sync' },
)
onUnmounted(() => void loadPersonalBackground(''))

const accountMenuProps: DropdownMenuProps = () => ({ role: 'menu' })

const accountMenuOptions = computed<DropdownOption[]>(() => [
  {
    key: 'profile',
    label: t('nav.personalCenter'),
    props: { role: 'menuitem' },
  },
  {
    key: 'problems',
    label: t('nav.authoredProblems'),
    props: { role: 'menuitem' },
  },
  {
    key: 'problem-sets',
    label: t('profile.tabs.problemSets'),
    props: { role: 'menuitem' },
  },
  {
    key: 'favorites',
    label: t('favorites.title'),
    props: { role: 'menuitem' },
  },
  {
    key: 'drive',
    label: t('profile.tabs.drive'),
    props: { role: 'menuitem' },
  },
  {
    key: 'settings',
    label: t('nav.securityPreferences'),
    props: { role: 'menuitem' },
  },
  { type: 'divider', key: 'account-actions' },
  {
    key: 'logout',
    label: t('common.logout'),
    props: { role: 'menuitem' },
  },
])

function selectAccountAction(key: string | number) {
  accountMenuShow.value = false
  const userId = auth.user?.id
  if (!userId) return
  if (key === 'logout') {
    void logout()
    return
  }
  if (
    key === 'profile' ||
    key === 'problems' ||
    key === 'problem-sets' ||
    key === 'favorites' ||
    key === 'drive' ||
    key === 'settings'
  ) {
    void router.push(`/user/mine/${key}`)
  }
}

watch(
  () => route.fullPath,
  () => {
    accountMenuShow.value = false
  },
)

// 侧栏三种模式：'hidden' (完全隐藏) | 'icon' (只显示图标) | 'expanded' (展开)
type SideSubMode = 'hidden' | 'icon' | 'expanded'

// 默认侧栏显示方式为：只显示图标 ('icon')
const sideSubMode = ref<SideSubMode>('icon')

const isSidebarMode = computed(() => mode.value === 'side')

// 侧栏是否处于可见/抽屉拉出状态
const isSidebarVisible = computed(() => {
  if (!isSidebarMode.value) return false
  if (sideSubMode.value === 'hidden') return drawerOpen.value
  return true
})

function returnToTopNavigation() {
  setMode('top')
}

function switchToSideMode() {
  setMode('side')
}

function setSideSubMode(targetMode: SideSubMode) {
  sideSubMode.value = targetMode
  if (targetMode === 'hidden') {
    drawerOpen.value = true // 切换为隐藏模式时默认拉出 Drawer，由用户点击 × 关闭
  }
}

async function logout() {
  await auth.logout()
  await router.push('/home')
}
</script>

<template>
  <div
    class="app-shell"
    :style="shellBackgroundStyle"
    :class="[
      `navigation-${mode}`,
      `side-submode-${sideSubMode}`,
      {
        'drawer-open': drawerOpen,
        'is-dark': isDark,
        'has-personal-background': Boolean(personalBackground),
        'has-panel-backdrop-blur': panelBackdropBlurEnabled,
      },
    ]"
  >
    <!-- 顶栏 Header -->
    <header class="topbar">
      <div class="topbar-left">
        <!-- 顶栏模式下：左侧“↙”按钮，点击切换到侧栏模式 -->
        <button
          v-if="mode === 'top'"
          class="icon-button mode-switch-btn"
          type="button"
          :title="$t('nav.sideMode')"
          :aria-label="$t('nav.sideMode')"
          @click="switchToSideMode"
        >
          <span aria-hidden="true">↙</span>
        </button>

        <!-- 侧栏完全隐藏模式下：顶栏左侧“☰”按钮打开侧栏 -->
        <button
          v-if="mode === 'side' && sideSubMode === 'hidden'"
          class="icon-button drawer-trigger"
          type="button"
          :title="$t('nav.openSidebar')"
          :aria-label="$t('nav.openSidebar')"
          @click="toggleDrawer"
        >
          <span aria-hidden="true">☰</span>
        </button>

        <!-- HsOJ 品牌 Logo -->
        <RouterLink class="brand" to="/home">
          {{ $t('common.appName') }}
        </RouterLink>

        <!-- 侧栏模式下的面包屑：HsOJ > 博客 > 文章，逐层可点击 -->
        <nav
          v-if="mode === 'side' && breadcrumbs.length > 1"
          class="topbar-breadcrumbs"
          :aria-label="$t('nav.breadcrumb')"
        >
          <template v-for="(crumb, index) in breadcrumbs" :key="crumb.key">
            <span
              v-if="index > 0"
              class="breadcrumb-separator"
              aria-hidden="true"
              >/</span
            >
            <RouterLink
              v-if="crumb.to && index < breadcrumbs.length - 1"
              class="breadcrumb-link"
              :to="crumb.to"
            >
              {{ crumb.label }}
            </RouterLink>
            <span v-else class="breadcrumb-current" :aria-current="'page'">{{
              crumb.label
            }}</span>
          </template>
        </nav>

        <!-- 顶栏模式下的横向导航菜单 -->
        <nav
          v-if="mode === 'top'"
          class="top-navigation"
          :aria-label="$t('nav.primary')"
        >
          <RouterLink
            v-for="item in navigationLinks"
            :key="item.path"
            :to="item.path"
            class="nav-item"
          >
            {{ $t(item.label) }}
          </RouterLink>
        </nav>
      </div>

      <!-- 右侧工具栏 -->
      <div class="toolbar">
        <FavoriteMenu v-if="auth.isAuthenticated" />
        <button
          class="icon-button"
          type="button"
          :aria-label="$t('common.toggleTheme')"
          @click="cycleTheme"
        >
          <span aria-hidden="true">{{ isDark ? '☀' : '☾' }}</span>
          <span class="sr-only">{{ $t('common.toggleTheme') }}</span>
        </button>

        <LanguageSwitcher />

        <RouterLink
          v-if="auth.isAuthenticated"
          class="icon-button chat-link"
          to="/chat"
          :title="$t('nav.chat')"
          :aria-label="$t('nav.chat')"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <rect x="2.75" y="4.75" width="18.5" height="14.5" rx="3" />
            <path d="m4.5 7.5 6.42 4.74a2 2 0 0 0 2.16 0L19.5 7.5" />
          </svg>
        </RouterLink>

        <RouterLink v-if="!auth.isAuthenticated" class="login-link" to="/login">
          {{ $t('common.login') }}
        </RouterLink>

        <div v-else class="user-menu">
          <NDropdown
            v-model:show="accountMenuShow"
            trigger="click"
            placement="bottom-end"
            :options="accountMenuOptions"
            :menu-props="accountMenuProps"
            :show-arrow="true"
            @select="selectAccountAction"
          >
            <button
              class="user-avatar"
              type="button"
              :aria-label="
                $t('nav.accountMenu', { name: auth.user?.displayName ?? '' })
              "
              aria-haspopup="menu"
              :aria-expanded="accountMenuShow"
            >
              {{ (auth.user?.displayName ?? '?').slice(0, 1).toUpperCase() }}
            </button>
          </NDropdown>
          <UserIdentity
            class="user-name"
            :user-id="auth.user?.id"
            :display-name="auth.user?.displayName"
            :role="auth.user?.role ?? 'user'"
            :tags="auth.user?.tags ?? []"
            :link="false"
            compact
          />
        </div>
      </div>
    </header>

    <!-- 情况 1：完全隐藏模式拉出抽屉时的背景半透明遮罩 -->
    <Transition name="sidebar-fade">
      <button
        v-if="mode === 'side' && sideSubMode === 'hidden' && drawerOpen"
        class="sidebar-overlay"
        type="button"
        :aria-label="$t('nav.closeSidebar')"
        @click="toggleDrawer"
      />
    </Transition>

    <!-- 侧栏 Sidebar -->
    <Transition name="sidebar-slide">
      <aside v-if="isSidebarVisible" class="side-navigation">
        <!-- 侧栏顶部控制区 -->
        <div class="sidebar-header">
          <!-- 情况 1：完全隐藏模式下拉出侧栏的顶部控制按钮 -->
          <template v-if="sideSubMode === 'hidden'">
            <!-- 左侧：固定图标，点击转为图标侧栏 -->
            <button
              class="icon-button"
              type="button"
              :title="$t('nav.convertToFixedSidebar')"
              :aria-label="$t('nav.convertToFixedSidebar')"
              @click="setSideSubMode('icon')"
            >
              <span aria-hidden="true">📌</span>
            </button>
            <div class="header-right-actions">
              <button
                class="icon-button"
                type="button"
                :title="$t('nav.topMode')"
                @click="returnToTopNavigation"
              >
                <span aria-hidden="true">↖</span>
              </button>
              <IconButton
                :label="$t('nav.closeSidebar')"
                @click="toggleDrawer"
              />
            </div>
          </template>

          <!-- 情况 2：只显示图标（默认模式），上方保留展开按钮 -->
          <template v-else-if="sideSubMode === 'icon'">
            <button
              class="icon-button expand-toggle-btn"
              type="button"
              :title="$t('nav.expandSidebar')"
              :aria-label="$t('nav.expandSidebar')"
              @click="setSideSubMode('expanded')"
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
              >
                <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
                <line x1="9" y1="3" x2="9" y2="21" />
              </svg>
            </button>
          </template>

          <!-- 情况 3：展开模式下的顶部控制按钮 -->
          <template v-else-if="sideSubMode === 'expanded'">
            <!-- 左侧：回缩为图标模式（<<） -->
            <button
              class="icon-button"
              type="button"
              :title="$t('nav.collapseSidebar')"
              :aria-label="$t('nav.collapseSidebar')"
              @click="setSideSubMode('icon')"
            >
              <span aria-hidden="true">«</span>
            </button>
            <div class="header-right-actions">
              <!-- 次右侧：切换成隐藏模式（取消固定图标 ⌖） -->
              <button
                class="icon-button"
                type="button"
                :title="$t('nav.switchToHiddenMode')"
                :aria-label="$t('nav.switchToHiddenMode')"
                @click="setSideSubMode('hidden')"
              >
                <span aria-hidden="true">⌖</span>
              </button>
              <!-- 最右侧：恢复顶栏显示模式（↗） -->
              <button
                class="icon-button"
                type="button"
                :title="$t('nav.topMode')"
                @click="returnToTopNavigation"
              >
                <span aria-hidden="true">↗</span>
              </button>
            </div>
          </template>
        </div>

        <!-- 导航菜单 -->
        <nav class="side-nav-list" :aria-label="$t('nav.primary')">
          <RouterLink
            v-for="item in navigationLinks"
            :key="item.path"
            :to="item.path"
            class="side-nav-item"
          >
            <!-- 个性化图标容器 -->
            <span class="nav-icon-wrapper">
              <!-- 1. 首页图标 -->
              <svg
                v-if="item.icon === 'home'"
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                <polyline points="9 22 9 12 15 12 15 22" />
              </svg>

              <!-- 2. 题目图标 -->
              <svg
                v-else-if="item.icon === 'problems'"
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <polyline points="16 18 22 12 16 6" />
                <polyline points="8 6 2 12 8 18" />
              </svg>

              <svg
                v-else-if="item.icon === 'problemSets'"
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <path
                  d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v17H6.5A2.5 2.5 0 0 0 4 22z"
                />
                <path d="M4 5.5v14A2.5 2.5 0 0 1 6.5 17H20" />
                <path d="M8 7h8M8 11h8" />
              </svg>

              <!-- 3. 提交记录图标 -->
              <svg
                v-else-if="item.icon === 'submissions'"
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
              </svg>

              <!-- 4. 比赛图标 -->
              <svg
                v-else-if="item.icon === 'contests'"
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <path d="M8 21h8" />
                <path d="M12 17v4" />
                <path d="M7 4h10v6a5 5 0 0 1-10 0z" />
                <path d="M7 6H4a2 2 0 0 0 2 4h1" />
                <path d="M17 6h3a2 2 0 0 1-2 4h-1" />
              </svg>

              <!-- 5. 讨论区图标 -->
              <svg
                v-else-if="item.icon === 'discussions'"
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <path
                  d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"
                />
              </svg>

              <!-- 5. 博客图标 -->
              <svg
                v-else-if="item.icon === 'blogs'"
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <path d="M12 20h9" />
                <path
                  d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"
                />
              </svg>

              <!-- 6. 我的创作（个人域）图标 -->
              <svg
                v-else-if="item.icon === 'pastebin'"
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <rect x="8" y="8" width="13" height="13" rx="2" />
                <path
                  d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"
                />
              </svg>

              <svg
                v-else-if="item.icon === 'personal'"
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                <circle cx="12" cy="7" r="4" />
              </svg>

              <!-- 7. 团队图标 -->
              <svg
                v-else-if="item.icon === 'teams'"
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                <circle cx="9" cy="7" r="4" />
                <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                <path d="M16 3.13a4 4 0 0 1 0 7.75" />
              </svg>

              <!-- 5. 工作区图标 -->
              <svg
                v-else-if="item.icon === 'workspace'"
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <rect x="2" y="3" width="20" height="14" rx="2" ry="2" />
                <line x1="8" y1="21" x2="16" y2="21" />
                <line x1="12" y1="17" x2="12" y2="21" />
              </svg>

              <!-- 6. 设置图标 -->
              <svg
                v-else-if="item.icon === 'settings'"
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <circle cx="12" cy="12" r="3" />
                <path
                  d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"
                />
              </svg>

              <!-- 7. 管理后台图标 -->
              <svg
                v-else-if="item.icon === 'admin'"
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
              </svg>
            </span>

            <!-- 文本名称：始终挂载，折叠态下通过容器裁切与淡出收起，避免图标重排抖动 -->
            <span
              class="nav-text"
              :aria-hidden="sideSubMode === 'icon' || undefined"
            >
              {{ $t(item.label) }}
            </span>

            <!-- 悬浮弹出提示框：在情况 2（只显示图标）下向右弹出 -->
            <span v-if="sideSubMode === 'icon'" class="nav-tooltip">
              {{ $t(item.label) }}
            </span>
          </RouterLink>
        </nav>
      </aside>
    </Transition>

    <!-- 页面内容主体 -->
    <main class="content">
      <RouterView />
    </main>
    <footer class="site-footer">
      <nav :aria-label="$t('sitePages.footerNavigation')">
        <RouterLink v-for="item in sitePageLinks" :key="item.path" :to="item.path">
          {{ $t(item.label) }}
        </RouterLink>
        <a
          href="https://stats.uptimerobot.com/0VmxOYz4Lc"
          target="_blank"
          rel="noopener noreferrer"
        >
          {{ $t('sitePages.serverStatus') }}
        </a>
      </nav>
    </footer>
  </div>
</template>

<style scoped>
/* 1. 主题变量配置（默认浅色模式） */
.app-shell {
  --topbar-height: 56px;
  --sidebar-width: 0px;

  /* 语义化颜色变量 */
  --color-bg-topbar: var(--bg-topbar, #ffffff);
  --color-bg-sidebar: var(--bg-sidebar, #ffffff);
  --color-bg-main: var(--bg-main, #f9fafb);
  --color-border: var(--border-color, rgba(0, 0, 0, 0.08));
  --color-text-primary: var(--text-primary, #111827);
  --color-text-secondary: var(--text-secondary, #4b5563);
  --color-hover-bg: var(--hover-bg, rgba(0, 0, 0, 0.05));
  --color-active-bg: var(--active-bg, rgba(0, 0, 0, 0.1));

  /* 悬浮提示框颜色规范 */
  --color-tooltip-bg: #1e293b;
  --color-tooltip-text: #ffffff;

  min-height: 100vh;
  display: block;
  background-color: var(--color-bg-main);
  background-size: cover;
  background-position: center;
  background-attachment: fixed;
  color: var(--color-text-primary);
  transition:
    background-color 0.2s ease,
    color 0.2s ease;
}

/* 2. 深色模式变量覆写 */
:global(html.dark) .app-shell,
:global(body.dark) .app-shell,
.app-shell.is-dark {
  --color-bg-topbar: var(--bg-topbar, #18181c);
  --color-bg-sidebar: var(--bg-sidebar, #18181c);
  --color-bg-main: var(--bg-main, #121214);
  --color-border: var(--border-color, rgba(255, 255, 255, 0.08));
  --color-text-primary: var(--text-primary, #f3f4f6);
  --color-text-secondary: var(--text-secondary, #9ca3af);
  --color-hover-bg: var(--hover-bg, rgba(255, 255, 255, 0.08));
  --color-active-bg: var(--active-bg, rgba(255, 255, 255, 0.16));

  --color-tooltip-bg: #334155;
  --color-tooltip-text: #f8fafc;
}

/* 3. 动态侧栏宽度控制 */
.app-shell.navigation-side.side-submode-icon {
  --sidebar-width: 60px;
}

.app-shell.navigation-side.side-submode-expanded {
  --sidebar-width: 220px;
}

.app-shell.navigation-side.side-submode-hidden {
  --sidebar-width: 0px;
}

/* 4. 顶栏 Topbar 样式 */
.topbar {
  position: fixed;
  top: 0;
  right: 0;
  left: var(--sidebar-width);
  height: var(--topbar-height);
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 1.25rem;
  background-color: var(--color-bg-topbar);
  border-bottom: 1px solid var(--color-border);
  color: var(--color-text-primary);
  z-index: 90;
  transition:
    left 0.2s ease-in-out,
    background-color 0.2s ease,
    border-color 0.2s ease;
}

.topbar-left {
  display: flex;
  align-items: center;
  flex: 1 1 auto;
  gap: 0.75rem;
  min-width: 0;
}

.brand {
  font-weight: 700;
  font-size: 1.125rem;
  color: var(--color-text-primary);
  text-decoration: none;
}

.top-navigation {
  display: flex;
  align-items: center;
  flex: 0 1 auto;
  gap: 0.25rem;
  min-width: 0;
  margin-left: 0.5rem;
}

.top-navigation .nav-item {
  padding: 0.4rem 0.75rem;
  border-radius: 6px;
  color: var(--color-text-secondary);
  text-decoration: none;
  font-size: 0.875rem;
  transition:
    color 0.15s,
    background-color 0.15s;
}

.top-navigation .nav-item:hover {
  color: var(--color-text-primary);
  background-color: var(--color-hover-bg);
}

.top-navigation .nav-item.router-link-active {
  color: var(--color-text-primary);
  background-color: var(--color-active-bg);
  font-weight: 600;
}

/* 工具栏与通用按钮样式 */
.toolbar {
  display: flex;
  align-items: center;
  flex: 0 0 auto;
  gap: 0.5rem;
  margin-left: auto;
  min-width: 0;
}

.icon-button,
.toolbar :deep(.favorite-trigger) {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border: none;
  border-radius: var(--button-radius);
  background: transparent;
  color: var(--color-text-primary);
  cursor: pointer;
  transition:
    background-color 0.15s,
    color 0.15s;
}

.icon-button:hover,
.toolbar :deep(.favorite-trigger:hover) {
  background-color: var(--color-hover-bg);
}

.icon-button:focus-visible,
.toolbar :deep(.favorite-trigger:focus-visible),
.user-avatar:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: 2px;
}

.toolbar > .icon-button,
.toolbar :deep(.favorite-menu) {
  flex: 0 0 auto;
}

.chat-link svg {
  width: 19px;
  height: 19px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.chat-link.router-link-active {
  background-color: var(--color-active-bg);
  color: var(--color-text-primary);
}

.login-link {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  white-space: nowrap;
  min-width: 64px;
  padding: 0.35rem 0.85rem;
  border-radius: var(--button-radius);
  border: 1px solid var(--color-border);
  color: var(--color-text-primary);
  text-decoration: none;
  font-size: 0.875rem;
  transition:
    background-color 0.15s,
    border-color 0.15s;
}

.login-link:hover {
  background-color: var(--color-hover-bg);
}

.user-menu {
  display: flex;
  align-items: center;
  flex: 0 0 auto;
  gap: 0.5rem;
}

.user-avatar {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  border-radius: 50%;
  background-color: var(--color-active-bg);
  color: var(--color-text-primary);
  font-weight: 600;
  text-decoration: none;
  border: 1px solid transparent;
  cursor: pointer;
  font-size: 0.875rem;
  transition:
    background-color 0.15s ease,
    border-color 0.15s ease;
}

.user-avatar:hover,
.user-avatar[aria-expanded='true'] {
  border-color: var(--color-border);
  background-color: var(--color-hover-bg);
}

.user-name {
  display: inline-flex;
  flex: 0 1 auto;
  min-width: 0;
  max-width: 340px;
  font-size: 0.875rem;
  color: var(--color-text-primary);
  font-weight: 600;
}

/* 5. 侧栏 Sidebar 样式 */
.side-navigation {
  box-sizing: border-box;
  position: fixed;
  top: 0;
  left: 0;
  bottom: 0;
  width: var(--sidebar-width);
  padding: 0;
  overflow: hidden;
  background-color: var(--color-bg-sidebar);
  border-right: 1px solid var(--color-border);
  color: var(--color-text-primary);
  z-index: 100;
  transition:
    width 0.2s ease-in-out,
    transform 0.2s ease-in-out,
    background-color 0.2s ease,
    border-color 0.2s ease;
  display: flex;
  flex-direction: column;
}

/* 情况 2（只显示图标）：取消溢出裁剪以便悬浮提示框弹出 */
.side-submode-icon .side-navigation,
.side-submode-icon .side-nav-list {
  overflow: visible;
}

/* 情况 1：隐藏模式 Drawer 适配 */
.side-submode-hidden .side-navigation {
  width: 220px;
  transform: translateX(-100%);
}

.side-submode-hidden.drawer-open .side-navigation {
  transform: translateX(0);
}

.sidebar-header {
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: flex-start;
  height: var(--topbar-height);
  min-height: var(--topbar-height);
  padding: 0 8px;
  gap: 0;
  overflow: hidden;
  border-bottom: 1px solid var(--color-border);
  flex-shrink: 0;
}

.sidebar-header > .icon-button {
  box-sizing: border-box;
  width: 43px;
  height: 36px;
  flex: 0 0 43px;
  padding: 0;
}

.header-right-actions {
  display: flex;
  align-items: center;
  gap: 0.25rem;
  margin-left: auto;
  flex-shrink: 0;
}

/* 侧栏导航菜单 */
.side-nav-list {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 4px;
  padding: 8px;
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
}

.side-nav-item {
  box-sizing: border-box;
  position: relative;
  display: flex;
  align-items: center;
  justify-content: flex-start;
  width: 100%;
  height: 42px;
  min-height: 42px;
  padding: 0;
  gap: 0;
  border-radius: 8px;
  color: var(--color-text-secondary);
  text-decoration: none;
  font-size: 0.875rem;
  white-space: nowrap;
  transition:
    color 0.15s,
    background-color 0.15s;
}

.side-nav-item:hover {
  color: var(--color-text-primary);
  background-color: var(--color-hover-bg);
}

.side-nav-item.router-link-active {
  color: var(--color-text-primary);
  background-color: var(--color-active-bg);
  font-weight: 600;
}

/* 图标居中与尺寸控制：所有子模式下左起 8px + 43px 槽位固定不变 */
.nav-icon-wrapper {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 43px;
  height: 42px;
  flex: 0 0 43px;
}

.nav-text {
  box-sizing: border-box;
  flex: 1 1 auto;
  min-width: 0;
  margin-left: 0;
  padding: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  opacity: 1;
  transition: opacity 0.15s ease;
}

.side-submode-expanded .nav-text,
.side-submode-hidden .nav-text {
  padding-right: 12px;
}

.side-submode-icon .nav-text {
  opacity: 0;
  pointer-events: none;
}

/* 情况 2 下向右平滑弹出的提示框（Tooltip） */
.nav-tooltip {
  position: absolute;
  left: calc(100% + 10px);
  top: 50%;
  transform: translateY(-50%) translateX(-6px);
  padding: 0.35rem 0.65rem;
  border-radius: 6px;
  background-color: var(--color-tooltip-bg);
  color: var(--color-tooltip-text);
  font-size: 0.8125rem;
  font-weight: 500;
  white-space: nowrap;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
  pointer-events: none;
  opacity: 0;
  visibility: hidden;
  transition:
    opacity 0.15s ease,
    transform 0.15s ease,
    visibility 0.15s ease;
  z-index: 120;
}

.side-submode-icon .side-nav-item:hover .nav-tooltip {
  opacity: 1;
  visibility: visible;
  transform: translateY(-50%) translateX(0);
}

/* 6. 遮罩层 */
.sidebar-overlay {
  position: fixed;
  inset: 0;
  background-color: rgba(0, 0, 0, 0.5);
  z-index: 95;
  border: none;
}

/* 7. 主内容区域偏移（排除侧栏后水平居中） */
.app-shell .content {
  display: block;
  box-sizing: border-box;
  width: calc(100% - var(--sidebar-width));
  min-width: 0;
  max-width: 1280px;
  padding-top: calc(var(--topbar-height) + 1.25rem);
  padding-left: 1.25rem;
  padding-right: 1.25rem;
  /* 动态计算 margin-left：侧栏宽度 + 排除侧栏后的剩余左右空白的一半 */
  margin-left: calc(
    var(--sidebar-width) + max(0px, (100% - var(--sidebar-width) - 1280px) / 2)
  );
  margin-right: auto;
  flex: 1;
  transition: margin-left 0.2s ease-in-out;
}

.chat-viewport .app-shell {
  grid-area: 1 / 1 / 2 / -1;
  display: flex;
  flex-direction: column;
  min-height: 0;
  min-width: 0;
}
.chat-viewport .content {
  min-height: 0;
  padding-block: calc(var(--topbar-height) + 12px) 12px;
}
.chat-viewport .site-footer {
  flex: none;
  padding-block: 8px;
}
@media (max-height: 720px) {
  .chat-viewport .content {
    padding-block: calc(var(--topbar-height) + 6px) 6px;
  }
  .chat-viewport .site-footer {
    padding-block: 4px;
    font-size: 12px;
  }
  .chat-viewport .site-footer nav {
    gap: 2px 12px;
  }
}

@supports (backdrop-filter: blur(30px)) {
  :global(
    .app-shell.has-personal-background.has-panel-backdrop-blur
      .content
      .card:not(
        .card .card,
        dialog,
        dialog *,
        [role='dialog'],
        [role='dialog'] *,
        [aria-modal='true'],
        [aria-modal='true'] *,
        [class*='dialog'],
        [class*='modal'],
        [class*='overlay'],
        [class*='loading'],
        .modal-backdrop *,
        .status-card
      )
  ) {
    background-color: color-mix(in srgb, var(--surface) 78%, transparent);
    backdrop-filter: blur(30px);
  }
}

/* 移动端/小屏幕适配 */
@media (max-width: 700px) {
  .app-shell.navigation-top {
    --topbar-height: 144px;
  }

  .navigation-top .topbar {
    flex-direction: column;
    align-items: stretch;
    justify-content: flex-start;
    gap: 8px;
    padding: 8px 16px;
  }

  .navigation-top .topbar-left {
    display: grid;
    grid-template-columns: 24px minmax(0, 1fr);
    flex: none;
    gap: 8px;
  }

  .navigation-top .top-navigation {
    grid-column: 1 / -1;
    flex-wrap: nowrap;
    width: 100%;
    margin: 0;
    overflow-x: auto;
    white-space: nowrap;
  }

  .navigation-top .top-navigation .nav-item {
    flex-shrink: 0;
  }

  .navigation-top .toolbar {
    flex: none;
    align-self: flex-end;
  }

  .navigation-top .user-name {
    display: none;
  }

  .chat-viewport .app-shell.navigation-top {
    --topbar-height: 86px;
  }
  .chat-viewport .navigation-top .topbar {
    display: grid;
    grid-template-columns: 32px minmax(0, 1fr) auto;
    grid-template-rows: 32px 34px;
    gap: 4px;
    padding-inline: 8px;
    align-items: center;
  }
  .chat-viewport .navigation-top .topbar-left {
    display: contents;
  }
  .chat-viewport .navigation-top .top-navigation {
    grid-row: 2;
  }
  .chat-viewport .navigation-top .toolbar {
    grid-area: 1 / 3;
    gap: 2px;
  }

  .app-shell.navigation-side.side-submode-icon,
  .app-shell.navigation-side.side-submode-expanded,
  .app-shell.navigation-side.side-submode-hidden {
    --sidebar-width: 0px;
  }

  .side-submode-icon .side-navigation,
  .side-submode-expanded .side-navigation {
    box-shadow: 12px 0 32px rgba(0, 0, 0, 0.18);
  }

  .side-submode-expanded .side-navigation {
    width: 220px;
  }

  .content {
    width: 100%;
    margin-left: 0;
    padding-left: 1rem;
    padding-right: 1rem;
  }
}

/* 顶栏面包屑（侧栏模式） */
.topbar-breadcrumbs {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 14px;
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
}

.breadcrumb-separator {
  opacity: 0.4;
}

.breadcrumb-link {
  color: inherit;
  opacity: 0.75;
  text-decoration: none;
}

.breadcrumb-link:hover {
  opacity: 1;
  text-decoration: underline;
}

.breadcrumb-current {
  font-weight: 600;
  opacity: 0.95;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 220px;
}

.site-footer {
  width: min(100% - 40px, 1280px);
  margin: 0 auto;
  padding: 18px 0 24px;
  border-top: 1px solid var(--border, rgba(0, 0, 0, 0.08));
  color: var(--muted, #6b7280);
}

.site-footer nav {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 10px 24px;
}

.site-footer a {
  color: inherit;
  text-decoration: none;
}

.site-footer a:hover,
.site-footer a:focus-visible {
  color: var(--text, #111827);
  text-decoration: underline;
}
</style>
