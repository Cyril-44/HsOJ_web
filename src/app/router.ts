import { createRouter, createWebHistory } from 'vue-router'
import { i18n } from '../shared/i18n'
import { useAuthStore } from '../features/auth/stores/auth'
import AppLayout from '../layouts/AppLayout.vue'
import AdminPage from '../pages/AdminPage.vue'
import HomePage from '../pages/HomePage.vue'
import LoginPage from '../pages/LoginPage.vue'
import ProblemDetailPage from '../pages/ProblemDetailPage.vue'
import ProblemEditPage from '../pages/ProblemEditPage.vue'
import ProblemGrantsPage from '../pages/ProblemGrantsPage.vue'
import ProblemSubmitPage from '../pages/ProblemSubmitPage.vue'
import ProblemTestdataPage from '../pages/ProblemTestdataPage.vue'
import ProblemsPage from '../pages/ProblemsPage.vue'
import RegisterPage from '../pages/RegisterPage.vue'
import SettingsPage from '../pages/SettingsPage.vue'
import SubmissionDetailPage from '../pages/SubmissionDetailPage.vue'
import SubmissionsPage from '../pages/SubmissionsPage.vue'
import TeamsPage from '../pages/TeamsPage.vue'
import WorkspacePage from '../pages/WorkspacePage.vue'
import PublicProfilePage from '../pages/PublicProfilePage.vue'

const routes = [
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
      {
        path: 'problems',
        component: ProblemsPage,
        meta: { title: 'problem.list', authRequired: true },
      },
      {
        path: 'problems/new',
        name: 'problem-new',
        component: ProblemEditPage,
        meta: { title: 'personalProblem.new', authRequired: true },
      },
      {
        path: 'problems/:slug',
        component: ProblemDetailPage,
        meta: { title: 'problem.detail', authRequired: true },
      },
      {
        path: 'problems/:slug/edit',
        component: ProblemEditPage,
        meta: { title: 'personalProblem.edit', authRequired: true },
      },
      {
        path: 'problems/:slug/submit',
        component: ProblemSubmitPage,
        meta: { title: 'problem.submitCode', authRequired: true },
      },
      {
        path: 'problems/:slug/testdata',
        component: ProblemTestdataPage,
        meta: { title: 'problem.testdata', authRequired: true },
      },
      {
        path: 'problems/:slug/grants',
        component: ProblemGrantsPage,
        meta: { title: 'problem.grants', authRequired: true },
      },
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
        path: 'users/:id/profile',
        component: PublicProfilePage,
        meta: { title: 'profile.public' },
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
