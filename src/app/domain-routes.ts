import type { RouteRecordRaw } from 'vue-router'
import ProblemDetailPage from '../pages/ProblemDetailPage.vue'
import ProblemEditPage from '../pages/ProblemEditPage.vue'
import ProblemGrantsPage from '../pages/ProblemGrantsPage.vue'
import ProblemSubmitPage from '../pages/ProblemSubmitPage.vue'
import ProblemTestdataPage from '../pages/ProblemTestdataPage.vue'
import ProblemsPage from '../pages/ProblemsPage.vue'
import type { DomainKind } from '../shared/domain/types'

/**
 * 域感知路由工厂：同一份路由记录同时挂到全域（`/problems`…）与团队域
 * （`/team/:teamUuid/problems`…）两个地址空间，页面组件完全复用。
 *
 * - 页面不接收 domainId prop，统一从 `useDomain()` 解构当前上下文；
 * - `meta.domainKind` 标记作用域，供导航守卫与布局读取；
 * - 比赛列表、讨论区、博客等域感知页面就绪后，只需往 SECTIONS 里加行。
 */
export function createDomainRoutes(scope: DomainKind): RouteRecordRaw[] {
  const domainKind: DomainKind = scope

  const sections: RouteRecordRaw[] = [
    {
      path: 'problems',
      name: scope === 'team' ? 'team-problems' : 'global-problems',
      component: ProblemsPage,
      meta: { title: 'problem.list', authRequired: true, domainKind },
    },
    {
      path: 'problems/new',
      name: scope === 'team' ? 'team-problem-new' : 'problem-new',
      component: ProblemEditPage,
      meta: { title: 'personalProblem.new', authRequired: true, domainKind },
    },
    {
      path: 'problems/:slug',
      component: ProblemDetailPage,
      meta: { title: 'problem.detail', authRequired: true, domainKind },
    },
    {
      path: 'problems/:slug/edit',
      component: ProblemEditPage,
      meta: { title: 'personalProblem.edit', authRequired: true, domainKind },
    },
    {
      path: 'problems/:slug/submit',
      component: ProblemSubmitPage,
      meta: { title: 'problem.submitCode', authRequired: true, domainKind },
    },
    {
      path: 'problems/:slug/testdata',
      component: ProblemTestdataPage,
      meta: { title: 'problem.testdata', authRequired: true, domainKind },
    },
    {
      path: 'problems/:slug/grants',
      component: ProblemGrantsPage,
      meta: { title: 'problem.grants', authRequired: true, domainKind },
    },
    // TODO(contests)：ContestsPage / ContestDetailPage 就绪后加入
    //   { path: 'contests', component: ContestsPage, ... } 与
    //   { path: 'contests/:contestId', component: ContestDetailPage, ... }，
    //   榜单由 ContestScoreboard 渲染（已实现）。
    // TODO(discussions / articles)：讨论区与博客列表页就绪后同样加入。
  ]

  return sections
}
