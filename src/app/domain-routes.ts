import DiscussionCreatePage from '../pages/DiscussionCreatePage.vue'
import ContestCreatePage from '../pages/ContestCreatePage.vue'
import BlogCreatePage from '../pages/BlogCreatePage.vue'
import type { RouteRecordRaw } from 'vue-router'
import BlogDetailPage from '../pages/BlogDetailPage.vue'
import BlogsPage from '../pages/BlogsPage.vue'
import ContestDetailPage from '../pages/ContestDetailPage.vue'
import ContestsPage from '../pages/ContestsPage.vue'
import DiscussionDetailPage from '../pages/DiscussionDetailPage.vue'
import DiscussionsPage from '../pages/DiscussionsPage.vue'
import ProblemDetailPage from '../pages/ProblemDetailPage.vue'
import ProblemEditPage from '../pages/ProblemEditPage.vue'
import ProblemSubmitPage from '../pages/ProblemSubmitPage.vue'
import ProblemSubmissionsPage from '../pages/ProblemSubmissionsPage.vue'
import ProblemsPage from '../pages/ProblemsPage.vue'
import ProblemIdePage from '../pages/ProblemIdePage.vue'
import type { DomainKind } from '../shared/domain/types'

/**
 * 域感知路由工厂：同一份路由记录挂到不同域作用域的地址空间，页面组件
 * 完全复用：
 * - global：`/problems`、`/discussions`、`/blogs`…（主题库默认根域）；
 * - team：`/team/:teamUuid/problems`…（团队域）；
 * - personal：`/personal/problems`、`/personal/blogs`…（个人域，
 *   按产品规则不注册讨论区）。
 *
 * - 页面不接收 domainId prop，统一从 `useDomain()` 解构当前上下文；
 * - `meta.domainKind` 标记作用域，供导航守卫与布局读取；
 * - 比赛列表/详情页就绪后加入 SECTIONS 即可。
 */
export function createDomainRoutes(
  scope: DomainKind | 'personal',
): RouteRecordRaw[] {
  const domainKind: DomainKind = scope === 'personal' ? 'global' : scope
  const personalWorkspace = scope === 'personal'

  const sections: RouteRecordRaw[] = [
    ...(scope === 'team' || scope === 'global'
      ? [
          {
            path: 'problem-sets',
            name: `${scope}-problem-sets`,
            component: () => import('../pages/ProblemSetsPage.vue'),
            meta: {
              title: 'problemSet.title',
              authRequired: true,
              domainKind,
              personalWorkspace,
            },
          },
          {
            path: 'problem-sets/:id',
            component: () => import('../pages/ProblemSetDetailPage.vue'),
            meta: {
              title: 'problemSet.title',
              authRequired: true,
              domainKind,
              personalWorkspace,
            },
          },
        ]
      : []),
    {
      path: 'problems',
      name: `${scope}-problems`,
      component: ProblemsPage,
      meta: {
        title: 'problem.list',
        authRequired: true,
        domainKind,
        personalWorkspace,
      },
    },
    {
      path: 'problems/new',
      name: `${scope}-problem-new`,
      component: ProblemEditPage,
      meta: {
        title: 'personalProblem.new',
        authRequired: true,
        domainKind,
        personalWorkspace,
      },
    },
    {
      path: 'problems/:slug',
      component: ProblemDetailPage,
      meta: {
        title: 'problem.detail',
        authRequired: true,
        domainKind,
        personalWorkspace,
      },
    },
    {
      path: 'problems/:slug/edit',
      component: ProblemEditPage,
      meta: {
        title: 'personalProblem.edit',
        authRequired: true,
        domainKind,
        personalWorkspace,
      },
    },
    {
      path: 'problems/:slug/submit',
      component: ProblemSubmitPage,
      meta: {
        title: 'problem.submitCode',
        authRequired: true,
        domainKind,
        personalWorkspace,
      },
    },
    {
      path: 'problems/:slug/submissions',
      component: ProblemSubmissionsPage,
      meta: {
        title: 'problem.submissions',
        authRequired: true,
        domainKind,
        personalWorkspace,
      },
    },
    {
      path: 'blogs',
      name: `${scope}-blogs`,
      component: BlogsPage,
      meta: {
        title: 'blog.title',
        authRequired: true,
        domainKind,
        personalWorkspace,
      },
    },
    {
      path: 'blogs/new',
      component: BlogCreatePage,
      meta: {
        title: 'blog.newPost',
        authRequired: true,
        domainKind,
        personalWorkspace,
      },
    },
    {
      path: 'blogs/:slug',
      component: BlogDetailPage,
      meta: {
        title: 'blog.title',
        authRequired: true,
        domainKind,
        personalWorkspace,
      },
    },
    {
      path: 'contests',
      name: `${scope}-contests`,
      component: ContestsPage,
      meta: {
        title: 'contest.list',
        authRequired: true,
        domainKind,
        personalWorkspace,
      },
    },
    {
      path: 'contests/new',
      component: ContestCreatePage,
      meta: {
        title: 'contest.create',
        authRequired: true,
        domainKind,
        personalWorkspace,
      },
    },
    {
      path: 'contests/:contestId/edit',
      component: ContestCreatePage,
      meta: {
        title: 'contest.edit',
        authRequired: true,
        domainKind,
        personalWorkspace,
      },
    },
    {
      path: 'contests/:contestId/problems/:problemLabel',
      component: ProblemDetailPage,
      meta: {
        title: 'problem.detail',
        authRequired: true,
        domainKind,
        personalWorkspace,
      },
    },
    {
      path: 'contests/:contestId/problems/:problemLabel/submit',
      component: ProblemSubmitPage,
      meta: {
        title: 'contest.inContestSubmit',
        authRequired: true,
        domainKind,
      },
    },
    {
      path: 'contests/:contestId',
      component: ContestDetailPage,
      meta: {
        title: 'contest.title',
        authRequired: true,
        domainKind,
        personalWorkspace,
      },
    },
  ]

  // 产品规则：讨论不允许在个人域创建/展示（仅根域与团队域注册讨论区）。
  if (scope !== 'personal') {
    sections.push(
      {
        path: 'discussions',
        name: scope === 'team' ? 'team-discussions' : 'global-discussions',
        component: DiscussionsPage,
        meta: {
          title: 'discussion.title',
          authRequired: true,
          domainKind,
          personalWorkspace,
        },
      },
      {
        path: 'discussions/new',
        component: DiscussionCreatePage,
        meta: {
          title: 'discussion.newThread',
          authRequired: true,
          domainKind,
          personalWorkspace,
        },
      },
      {
        path: 'discussions/:id',
        component: DiscussionDetailPage,
        meta: {
          title: 'discussion.title',
          authRequired: true,
          domainKind,
          personalWorkspace,
        },
      },
    )
  }

  return sections
}

/** IDE has its own viewport workspace instead of the site/team navigation shell. */
export function createIdeRoutes(): RouteRecordRaw[] {
  return [
    { prefix: '', domainKind: 'global', personalWorkspace: false },
    { prefix: '/personal', domainKind: 'global', personalWorkspace: true },
    { prefix: '/team/:teamUuid', domainKind: 'team', personalWorkspace: false },
  ].map(({ prefix, domainKind, personalWorkspace }) => ({
    path: `${prefix}/problems/:slug/ide`,
    component: ProblemIdePage,
    meta: {
      title: 'ide.title',
      authRequired: true,
      ideWorkspace: true,
      domainKind,
      personalWorkspace,
    },
  }))
}
