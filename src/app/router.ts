import ContestInvitationPage from '../pages/ContestInvitationPage.vue'
import TemporarySubmissionPage from '../pages/TemporarySubmissionPage.vue'
import TeamCreatePage from '../pages/TeamCreatePage.vue'
import ShareDownloadPage from '../pages/ShareDownloadPage.vue'
import PastebinPage from '../pages/PastebinPage.vue'
import PasteDetailPage from '../pages/PasteDetailPage.vue'
import ChatPage from '../pages/ChatPage.vue'
import TeamInvitationPage from '../pages/TeamInvitationPage.vue'
import FavoritesPage from '../pages/FavoritesPage.vue'
import SitePage from '../pages/SitePage.vue'
import ProblemSetsPage from '../pages/ProblemSetsPage.vue'
import ProblemSetDetailPage from '../pages/ProblemSetDetailPage.vue'
import AdminFileImportDomainsPage from '../pages/AdminFileImportDomainsPage.vue'
import AdminProblemBanksPage from '../pages/AdminProblemBanksPage.vue'
import AdminSubmissionBatchPage from '../pages/AdminSubmissionBatchPage.vue'
import type { RouteRecordRaw } from 'vue-router'
import {
  createRouter,
  createWebHistory,
  isNavigationFailure,
  NavigationFailureType,
} from 'vue-router'
import { i18n } from '../shared/i18n'
import { applyRouteTitle } from '../shared/navigation/usePageTitle'
import { pageTransition } from '../shared/navigation/page-transition'
import {
  cancelActiveRoutePrefetch,
  prefetchRoute,
} from '../shared/navigation/route-prefetch'
import {
  startNativeNavIndicator,
  type NativeNavHandle,
} from '../shared/navigation/native-nav-indicator'
import { useAuthStore } from '../features/auth/stores/auth'
import { ADMIN_CAPABILITIES, adminCapabilityForRoute, hasAdminCapability, firstAdminRoute } from '../features/admin/capabilities'
import AppLayout from '../layouts/AppLayout.vue'
import AdminLayout from '../layouts/AdminLayout.vue'
import AdminPage from '../pages/AdminPage.vue'
import AdminRecaptchaPage from '../pages/AdminRecaptchaPage.vue'
import AdminPermissionsPage from '../pages/AdminPermissionsPage.vue'
import AdminUsersPage from '../pages/AdminUsersPage.vue'
import AdminLogsPage from '../pages/AdminLogsPage.vue'
import AdminTranslatePage from '../pages/AdminTranslatePage.vue'
import AdminTrashPage from '../pages/AdminTrashPage.vue'
import AdminJudgePage from '../pages/AdminJudgePage.vue'
import DrivePage from '../pages/DrivePage.vue'
import HomePage from '../pages/HomePage.vue'
import LoginPage from '../pages/LoginPage.vue'
import RegisterPage from '../pages/RegisterPage.vue'
import SettingsPage from '../pages/SettingsPage.vue'
import SubmissionDetailPage from '../pages/SubmissionDetailPage.vue'
import SubmissionsPage from '../pages/SubmissionsPage.vue'
import TeamHomePage from '../pages/TeamHomePage.vue'
import TeamMembersPage from '../pages/TeamMembersPage.vue'
import TeamSubmissionsPage from '../pages/TeamSubmissionsPage.vue'
import TeamsPage from '../pages/TeamsPage.vue'
import UsersPage from '../pages/UsersPage.vue'
import UserProfileBlogsPage from '../pages/UserProfileBlogsPage.vue'
import UserProfileContestsPage from '../pages/UserProfileContestsPage.vue'
import UserProfileDiscussionsPage from '../pages/UserProfileDiscussionsPage.vue'
import UserProfileProblemsPage from '../pages/UserProfileProblemsPage.vue'
import UserProfileLayout from '../layouts/UserProfileLayout.vue'
import PublicProfilePage from '../pages/PublicProfilePage.vue'
import TeamLayout from '../layouts/TeamLayout.vue'
import { createWorkspaceRoutes, createIdeRoutes } from './workspace-routes'

const routes: RouteRecordRaw[] = [
  ...createIdeRoutes(),
  {
    path: '/file-shares/:token',
    component: ShareDownloadPage,
    meta: { title: 'fileShare.title' },
  },
  { path: '/', redirect: '/home' },
  { path: '/login', component: LoginPage, meta: { title: 'auth.loginTitle' } },
  {
    path: '/register',
    component: RegisterPage,
    meta: { title: 'auth.registerTitle' },
  },
  {
    path: '/',
    component: AppLayout,
    children: [
      {
        path: 'pastebin',
        name: 'pastebin-list',
        component: PastebinPage,
        meta: { title: 'nav.pastebin', authRequired: true },
      },
      {
        path: 'pastebin/new',
        component: PasteDetailPage,
        meta: { title: 'nav.pastebin', authRequired: true },
      },
      {
        path: 'pastebin/:id',
        component: PasteDetailPage,
        meta: { title: 'nav.pastebin', authRequired: true },
      },
      {
        path: 'chat',
        name: 'chat',
        component: ChatPage,
        meta: { title: 'nav.chat', authRequired: true },
      },
      {
        path: 'team-invitations/:id',
        component: TeamInvitationPage,
        meta: { title: 'social.invitations', authRequired: true },
      },
      {
        path: 'contest-invitations/:invitationId',
        component: ContestInvitationPage,
        meta: { title: 'contest.access.invitations', authRequired: true },
      },
      { path: 'home', component: HomePage, meta: { title: 'nav.home' } },
      {
        path: 'about',
        component: SitePage,
        props: { page: 'about' },
        meta: { title: 'sitePages.about' },
      },
      {
        path: 'about/terms-of-service',
        component: SitePage,
        props: { page: 'terms-of-service' },
        meta: { title: 'sitePages.termsOfService' },
      },
      {
        path: 'about/privacy-policy',
        component: SitePage,
        props: { page: 'privacy-policy' },
        meta: { title: 'sitePages.privacyPolicy' },
      },
      {
        path: 'about/disclaimer',
        component: SitePage,
        props: { page: 'disclaimer' },
        meta: { title: 'sitePages.disclaimer' },
      },
      // 全局域题目区（/problems…）：与团队域共享同一套页面组件。
      ...createWorkspaceRoutes('site'),
      { path: 'personal', children: createWorkspaceRoutes('personal') },
      {
        path: 'teams/new',
        component: TeamCreatePage,
        meta: { title: 'team.add', authRequired: true },
      },
      {
        path: 'submissions',
        component: SubmissionsPage,
        meta: { title: 'nav.submissions', authRequired: true },
      },
      {
        path: 'submissions/temporary/new',
        component: TemporarySubmissionPage,
        meta: { title: 'temporarySubmission.title', authRequired: true },
      },
      {
        path: 'submissions/:id',
        component: SubmissionDetailPage,
        meta: { title: 'submission.detail', authRequired: true },
      },
      {
        path: 'teams',
        component: TeamsPage,
        meta: { title: 'team.title', authRequired: true },
      },
      // 用户列表：全站用户目录（匿名面收敛后需登录）。
      {
        path: 'users',
        component: UsersPage,
        meta: { title: 'users.title', authRequired: true },
      },
      {
        path: 'user/:id(mine)',
        component: UserProfileLayout,
        children: [
          { path: '', redirect: '/user/mine/profile' },
          {
            path: 'profile',
            component: PublicProfilePage,
            meta: { title: 'profile.public', authRequired: true },
          },
          {
            path: 'problems',
            component: UserProfileProblemsPage,
            meta: {
              title: 'profile.tabs.problems',
              authRequired: true,
              ownOnly: true,
            },
          },
          {
            path: 'discussions',
            component: UserProfileDiscussionsPage,
            meta: {
              title: 'profile.tabs.discussions',
              authRequired: true,
              ownOnly: true,
            },
          },
          {
            path: 'contests',
            component: UserProfileContestsPage,
            meta: {
              title: 'profile.tabs.contests',
              authRequired: true,
              ownOnly: true,
            },
          },
          {
            path: 'blogs',
            component: UserProfileBlogsPage,
            meta: {
              title: 'profile.tabs.blogs',
              authRequired: true,
              ownOnly: true,
            },
          },
          {
            path: 'problem-sets',
            component: ProblemSetsPage,
            meta: {
              title: 'problemSet.title',
              authRequired: true,
              ownOnly: true,
            },
          },
          {
            path: 'problem-sets/:problemSetId',
            component: ProblemSetDetailPage,
            meta: {
              title: 'problemSet.title',
              authRequired: true,
              ownOnly: true,
            },
          },
          {
            path: 'favorites',
            component: FavoritesPage,
            meta: {
              title: 'favorites.title',
              authRequired: true,
              ownOnly: true,
            },
          },
          {
            path: 'drive',
            component: DrivePage,
            meta: { title: 'drive.title', authRequired: true, ownOnly: true },
          },
          {
            path: 'settings',
            component: SettingsPage,
            meta: {
              title: 'profile.tabs.settings',
              authRequired: true,
              ownOnly: true,
            },
          },
        ],
      },
      {
        path: 'workspace',
        component: DrivePage,
        meta: { title: 'nav.workspace', authRequired: true },
      },
      {
        path: 'drive',
        component: DrivePage,
        meta: { title: 'drive.title', authRequired: true },
      },
      {
        path: 'settings',
        component: SettingsPage,
        meta: { title: 'nav.settings', authRequired: true },
      },
      {
        path: 'admin',
        component: AdminLayout,
        meta: { title: 'nav.admin', authRequired: true },
        children: [
          {
            path: '',
            component: AdminPage,
            meta: { title: 'nav.admin', authRequired: true },
          },
          {
            path: 'users',
            component: AdminUsersPage,
            meta: { title: 'adminUsers.title', authRequired: true },
          },
          {
            path: 'recaptcha',
            component: AdminRecaptchaPage,
            meta: { title: 'adminRecaptcha.title', authRequired: true },
          },
          {
            path: 'file-import-domains',
            component: AdminFileImportDomainsPage,
            meta: { title: 'adminImportDomains.title', authRequired: true },
          },
          {
            path: 'logs',
            component: AdminLogsPage,
            meta: { title: 'adminLogs.title', authRequired: true },
          },
          {
            path: 'submissions',
            component: SubmissionsPage,
            meta: { title: 'nav.submissions', authRequired: true, adminContext: true },
          },
          {
            path: 'submissions/batches/:batchId',
            component: AdminSubmissionBatchPage,
            meta: {
              title: 'adminBatch.title',
              authRequired: true,
              adminContext: true,
              adminCapability: ADMIN_CAPABILITIES.submissions,
            },
          },
          {
            path: 'judge',
            component: AdminJudgePage,
            meta: { title: 'adminJudge.title', authRequired: true },
          },
          {
            path: 'translate',
            component: AdminTranslatePage,
            meta: { title: 'adminTranslate.title', authRequired: true },
          },
          {
            path: 'problems/trash',
            component: AdminTrashPage,
            meta: { title: 'trash.title', authRequired: true },
          },
          {
            path: 'problem-banks',
            component: AdminProblemBanksPage,
            meta: { title: 'adminBanks.title', authRequired: true },
          },
        ],
      },
      {
        // 用户管理与权限管理已合并到 /admin/users；旧地址重定向。
        path: 'admin/permissions',
        redirect: '/admin/users',
      },
      // 个人中心内容仅本人可见；访客主页只显示公开资料。
      {
        path: 'users/:id',
        component: UserProfileLayout,
        children: [
          {
            path: '',
            redirect: (to) => `/users/${String(to.params.id)}/profile`,
          },
          {
            path: 'profile',
            component: PublicProfilePage,
            meta: { title: 'profile.public', authRequired: true },
          },
          {
            path: 'problems',
            component: UserProfileProblemsPage,
            meta: {
              title: 'profile.tabs.problems',
              authRequired: true,
              ownOnly: true,
            },
          },
          {
            path: 'discussions',
            component: UserProfileDiscussionsPage,
            meta: {
              title: 'profile.tabs.discussions',
              authRequired: true,
              ownOnly: true,
            },
          },
          {
            path: 'contests',
            component: UserProfileContestsPage,
            meta: {
              title: 'profile.tabs.contests',
              authRequired: true,
              ownOnly: true,
            },
          },
          {
            path: 'blogs',
            component: UserProfileBlogsPage,
            meta: {
              title: 'profile.tabs.blogs',
              authRequired: true,
              ownOnly: true,
            },
          },
          {
            path: 'problem-sets',
            component: ProblemSetsPage,
            meta: {
              title: 'problemSet.title',
              authRequired: true,
              ownOnly: true,
            },
          },
          {
            path: 'problem-sets/:problemSetId',
            component: ProblemSetDetailPage,
            meta: {
              title: 'problemSet.title',
              authRequired: true,
              ownOnly: true,
            },
          },
          {
            path: 'favorites',
            component: FavoritesPage,
            meta: {
              title: 'favorites.title',
              authRequired: true,
              ownOnly: true,
            },
          },
          // 云盘整合为个人主页页签（仅本人可见入口；数据永远只属本人）。
          {
            path: 'drive',
            component: DrivePage,
            meta: { title: 'drive.title', authRequired: true, ownOnly: true },
          },
          {
            path: 'settings',
            component: SettingsPage,
            meta: {
              title: 'profile.tabs.settings',
              authRequired: true,
              ownOnly: true,
            },
          },
        ],
      },
      // 团队域：UUID 专属路由入口，子路由与全域共享页面组件。
      {
        path: 'team/:teamUuid',
        component: TeamLayout,
        children: [
          {
            path: '',
            redirect: (to) => `/team/${String(to.params.teamUuid)}/home`,
          },
          {
            path: 'contest-invitations/:invitationId',
            component: ContestInvitationPage,
            meta: { title: 'contest.access.invitations', authRequired: true },
          },
          {
            path: 'home',
            component: TeamHomePage,
            meta: {
              title: 'team.overview',
              authRequired: true,
              workspaceKind: 'team',
            },
          },
          ...createWorkspaceRoutes('team'),
          {
            path: 'members',
            component: TeamMembersPage,
            meta: {
              title: 'team.members',
              authRequired: true,
              workspaceKind: 'team',
            },
          },
          {
            path: 'submissions',
            component: TeamSubmissionsPage,
            meta: {
              title: 'team.tabs.submissions',
              authRequired: true,
              workspaceKind: 'team',
            },
          },
          {
            path: 'permissions',
            component: AdminPermissionsPage,
            meta: {
              title: 'permissions.panelTitle',
              authRequired: true,
              workspaceKind: 'team',
            },
          },
        ],
      },
      { path: ':pathMatch(.*)*', redirect: '/home' },
    ],
  },
]

const router = createRouter({ history: createWebHistory(), routes })

let activeResolveId = 0
let activeResolveHandle: NativeNavHandle | null = null
let guardBeganTransition = false

router.beforeEach(async (to, from) => {
  const crossPath = from.matched.length === 0 || to.path !== from.path
  guardBeganTransition = crossPath
  if (crossPath) {
    pageTransition.beginNavigation()
  }
  const auth = useAuthStore()
  if (to.meta.authRequired && !auth.isAuthenticated) {
    await auth.loadCurrentUser()
  }
  if (to.path === '/admin' || to.path.startsWith('/admin/')) {
    if (auth.user?.role === 'moderator' && auth.user.adminPermissions === undefined) {
      await auth.loadCurrentUser()
    }
    if (to.path === '/admin' && auth.user?.role === 'moderator') {
      const destination = firstAdminRoute(auth.user)
      return destination ? { path: destination, replace: true } : { path: '/home', replace: true }
    }
    const required = adminCapabilityForRoute(to.path, to.meta.adminCapability)
    if (
      auth.isAuthenticated &&
      to.meta.adminCapability &&
      required &&
      !hasAdminCapability(auth.user, required)
    ) {
      return { path: '/admin/submissions', replace: true }
    }
  }
  if (to.meta.authRequired && !auth.isAuthenticated) {
    return { path: '/login', query: { redirect: to.fullPath } }
  }
  if (to.meta.ownOnly) {
    const routeUserId = Array.isArray(to.params.id)
      ? to.params.id[0]
      : to.params.id
    if (routeUserId === 'mine') return true
    if (typeof routeUserId === 'string' && routeUserId !== auth.user?.id) {
      return { path: `/users/${routeUserId}/profile` }
    }
  }
  const legacyOwnMatch = to.path.match(
    /^\/users\/([^/]+)\/(profile|problems|discussions|contests|blogs|drive|settings)$/,
  )
  if (legacyOwnMatch && legacyOwnMatch[1] === auth.user?.id) {
    return {
      path: `/user/mine/${legacyOwnMatch[2]}`,
      query: to.query,
      hash: to.hash,
      replace: true,
    }
  }
  if (
    to.path === '/workspace' ||
    to.path === '/drive' ||
    to.path === '/settings'
  ) {
    return {
      path:
        to.path === '/settings' ? '/user/mine/settings' : '/user/mine/drive',
      query: to.query,
      hash: to.hash,
      replace: true,
    }
  }
  return true
})

router.beforeResolve(async (to, from) => {
  const shouldPrefetch = from.matched.length === 0 || to.path !== from.path
  if (!shouldPrefetch) return true

  const resolveId = ++activeResolveId
  const abortController = new AbortController()
  let stoppedByBrowser = false
  const handle = startNativeNavIndicator(() => {
    stoppedByBrowser = true
    abortController.abort()
  })
  activeResolveHandle = handle

  try {
    await prefetchRoute(to, from, abortController.signal)
    if (stoppedByBrowser && resolveId === activeResolveId) {
      return false
    }
    return true
  } finally {
    if (resolveId === activeResolveId) {
      activeResolveHandle = null
      await handle.stop()
    }
  }
})

router.afterEach((to, _from, failure) => {
  const startedThisGuard = guardBeganTransition
  guardBeganTransition = false
  // 基础标题；详情（题目名/博客名…）由 usePageTitle 登记并随行。
  if (!failure) {
    applyRouteTitle(
      `${i18n.global.t(String(to.meta.title ?? 'common.appName'))} · HsOJ`,
    )
    pageTransition.markRouteSettled(false)
    return
  }
  // Cancelled navigations were superseded by a newer beforeEach; let the newer navId own the transition.
  if (isNavigationFailure(failure, NavigationFailureType.cancelled)) return
  // Duplicated clicks on the same route must not cut short an in-flight prefetch.
  if (isNavigationFailure(failure, NavigationFailureType.duplicated)) {
    if (startedThisGuard) pageTransition.markRouteSettled(true)
    return
  }
  if (isNavigationFailure(failure, NavigationFailureType.aborted)) {
    cancelActiveRoutePrefetch()
    void activeResolveHandle?.stop()
    activeResolveHandle = null
    pageTransition.markRouteSettled(true)
  }
})

router.onError(() => {
  guardBeganTransition = false
  cancelActiveRoutePrefetch()
  void activeResolveHandle?.stop()
  activeResolveHandle = null
  pageTransition.failNavigation()
})

export default router
