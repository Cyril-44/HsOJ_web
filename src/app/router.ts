import { createRouter, createWebHistory } from 'vue-router'
import { i18n } from '../shared/i18n'
import { useAuthStore } from '../features/auth/stores/auth'
import { useWorkspaceStore } from '../features/workspace/stores/workspace'
import { useTeamStore } from '../features/team/stores/team'
import AppLayout from '../layouts/AppLayout.vue'
import GenericPage from '../pages/GenericPage.vue'
import LoginPage from '../pages/LoginPage.vue'
import RegisterPage from '../pages/RegisterPage.vue'
import ProblemsPage from '../pages/ProblemsPage.vue'
import ProblemDetailPage from '../pages/ProblemDetailPage.vue'

const routes = [
  { path: '/', redirect: '/home' },
  { path: '/login', component: LoginPage, meta: { title: 'auth.loginTitle' } },
  { path: '/register', component: RegisterPage, meta: { title: 'auth.registerTitle' } },
  {
    path: '/',
    component: AppLayout,
    children: [
      { path: 'home', component: GenericPage, meta: { title: 'nav.home' } },
      { path: 'problems', component: ProblemsPage, meta: { title: 'problem.list', authRequired: true } },
      { path: 'problems/:slug', component: ProblemDetailPage, meta: { title: 'problem.detail', authRequired: true } },
      { path: 'problems/:slug/submit', component: GenericPage, meta: { title: 'problem.submitCode', authRequired: true } },
      { path: 'submissions', component: GenericPage, meta: { title: 'nav.submissions' } },
      { path: 'submissions/:id', component: GenericPage, meta: { title: 'nav.submissions' } },
      { path: 'contests', component: GenericPage, meta: { title: 'contest.list' } },
      { path: 'contests/:id', component: GenericPage, meta: { title: 'contest.title' } },
      { path: 'articles', component: GenericPage, meta: { title: 'article.title' } },
      { path: 'articles/:slug', component: GenericPage, meta: { title: 'article.read' } },
      { path: 'discussions', component: GenericPage, meta: { title: 'discussion.title' } },
      { path: 'discussions/:id', component: GenericPage, meta: { title: 'discussion.title' } },
      { path: 'chat', component: GenericPage, meta: { title: 'nav.chat' } },
      { path: 'workspace/drive', component: GenericPage, meta: { title: 'drive.title', authRequired: true, workspaceRequired: true } },
      { path: 'workspace/drive/:folderId', component: GenericPage, meta: { title: 'drive.title', authRequired: true, workspaceRequired: true } },
      { path: 'workspace/personal-problems', component: GenericPage, meta: { title: 'personalProblem.title', authRequired: true, workspaceRequired: true } },
      { path: 'workspace/personal-problems/new', component: GenericPage, meta: { title: 'personalProblem.new', authRequired: true, workspaceRequired: true } },
      { path: 'workspace/personal-problems/:id/edit', component: GenericPage, meta: { title: 'personalProblem.title', authRequired: true, workspaceRequired: true } },
      { path: 'workspace/collections', component: GenericPage, meta: { title: 'collection.title', authRequired: true, workspaceRequired: true } },
      { path: 'workspace/collections/:folderId', component: GenericPage, meta: { title: 'collection.title', authRequired: true, workspaceRequired: true } },
      { path: 'workspace/settings', component: GenericPage, meta: { title: 'nav.settings', authRequired: true, workspaceRequired: true } },
      { path: 'teams', component: GenericPage, meta: { title: 'nav.teams', authRequired: true } },
      { path: 'teams/create', component: GenericPage, meta: { title: 'team.title', authRequired: true } },
      { path: 'teams/:teamSlug/overview', component: GenericPage, meta: { title: 'team.overview', authRequired: true, teamPermission: 'team.read' } },
      { path: 'teams/:teamSlug/members', component: GenericPage, meta: { title: 'team.members', authRequired: true, teamPermission: 'team.manage' } },
      { path: 'teams/:teamSlug/problem-sets', component: GenericPage, meta: { title: 'team.problemSets', authRequired: true, teamPermission: 'team.read' } },
      { path: 'teams/:teamSlug/contests', component: GenericPage, meta: { title: 'team.contests', authRequired: true, teamPermission: 'contest.manage' } },
      { path: 'teams/:teamSlug/drive', component: GenericPage, meta: { title: 'team.drive', authRequired: true, teamPermission: 'drive.write' } },
      { path: 'teams/:teamSlug/settings', component: GenericPage, meta: { title: 'team.settings', authRequired: true, teamPermission: 'team.manage' } },
      { path: 'admin', component: GenericPage, meta: { title: 'nav.admin', authRequired: true } },
    ],
  },
]

const router = createRouter({ history: createWebHistory(), routes })
router.beforeEach(async (to) => {
  const auth = useAuthStore()
  if (to.meta.authRequired && !auth.isAuthenticated && localStorage.getItem('oj.accessToken')) {
    await auth.loadCurrentUser()
  }
  if (to.meta.authRequired && !auth.isAuthenticated) return { path: '/login', query: { redirect: to.fullPath } }
  if (to.meta.workspaceRequired && useWorkspaceStore().current.type !== 'personal') return '/home'
  if (to.meta.teamPermission && useTeamStore().currentRole === 'viewer' && to.meta.teamPermission !== 'team.read') return '/home'
  return true
})
router.afterEach((to) => {
  document.title = `${i18n.global.t(String(to.meta.title ?? 'common.appName'))} · HsOJ`
})
export default router
