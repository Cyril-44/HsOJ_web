import type { RouteRecordRaw } from 'vue-router'
import { createRouter, createWebHistory } from 'vue-router'
import { i18n } from '../shared/i18n'
import { useAuthStore } from '../features/auth/stores/auth'
import AppLayout from '../layouts/AppLayout.vue'
import AdminPage from '../pages/AdminPage.vue'
import AdminPermissionsPage from '../pages/AdminPermissionsPage.vue'
import HomePage from '../pages/HomePage.vue'
import LoginPage from '../pages/LoginPage.vue'
import RegisterPage from '../pages/RegisterPage.vue'
import SettingsPage from '../pages/SettingsPage.vue'
import SubmissionDetailPage from '../pages/SubmissionDetailPage.vue'
import SubmissionsPage from '../pages/SubmissionsPage.vue'
import TeamHomePage from '../pages/TeamHomePage.vue'
import TeamMembersPage from '../pages/TeamMembersPage.vue'
import TeamsPage from '../pages/TeamsPage.vue'
import WorkspacePage from '../pages/WorkspacePage.vue'
import PublicProfilePage from '../pages/PublicProfilePage.vue'
import TeamLayout from '../layouts/TeamLayout.vue'
import { createDomainRoutes } from './domain-routes'

const routes: RouteRecordRaw[] = [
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
      { path: 'home', component: HomePage, meta: { title: 'nav.home' } },
      // 全局域题目区（/problems…）：与团队域共享同一套页面组件。
      ...createDomainRoutes('global'),
      // 个人域：当前登录用户的个人创作区（题目/博客/比赛；讨论不注册）。
      ...createDomainRoutes('personal').map((record) => ({
        ...record,
        path: `personal/${String(record.path).replace(/^\/+/, '')}`,
      })),
      {
        path: 'submissions',
        component: SubmissionsPage,
        meta: { title: 'nav.submissions', authRequired: true },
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
      {
        path: 'workspace',
        component: WorkspacePage,
        meta: { title: 'nav.workspace', authRequired: true },
      },
      {
        path: 'settings',
        component: SettingsPage,
        meta: { title: 'nav.settings', authRequired: true },
      },
      {
        path: 'admin',
        component: AdminPage,
        meta: { title: 'nav.admin', authRequired: true },
      },
      {
        path: 'admin/permissions',
        component: AdminPermissionsPage,
        meta: { title: 'permissions.panelTitle', authRequired: true },
      },
      {
        path: 'users/:id/profile',
        component: PublicProfilePage,
        meta: { title: 'profile.public' },
      },
      // 团队域：UUID 专属路由入口，子路由与全域共享页面组件。
      {
        path: 'team/:teamUuid',
        component: TeamLayout,
        children: [
          { path: '', redirect: (to) => `/team/${String(to.params.teamUuid)}/home` },
          { path: 'home', component: TeamHomePage, meta: { title: 'team.overview', authRequired: true, domainKind: 'team' } },
          ...createDomainRoutes('team'),
          { path: 'members', component: TeamMembersPage, meta: { title: 'team.members', authRequired: true, domainKind: 'team' } },
          {
            path: 'permissions',
            component: AdminPermissionsPage,
            meta: { title: 'permissions.panelTitle', authRequired: true, domainKind: 'team' },
          },
        ],
      },
      { path: ':pathMatch(.*)*', redirect: '/home' },
    ],
  },
]

const router = createRouter({ history: createWebHistory(), routes })

router.beforeEach(async (to) => {
  const auth = useAuthStore()
  if (
    to.meta.authRequired &&
    !auth.isAuthenticated &&
    localStorage.getItem('oj.accessToken')
  ) {
    await auth.loadCurrentUser()
  }
  if (to.meta.authRequired && !auth.isAuthenticated) {
    return { path: '/login', query: { redirect: to.fullPath } }
  }
  return true
})

router.afterEach((to) => {
  document.title = `${i18n.global.t(String(to.meta.title ?? 'common.appName'))} · HsOJ`
})

export default router
