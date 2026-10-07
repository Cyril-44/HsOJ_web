import { watchEffect } from 'vue'

/**
 * 页面标题详情：路由 afterEach 已写入基础标题（路由 meta.title）；
 * 页面加载到实体后调用 usePageTitle(() => 名称) 追加详情
 * （题目名/博客名/比赛名…），离开页面自动还原路由基础标题。
 */
export function usePageTitle(detail: () => string | null | undefined) {
  const routeBase = document.title
  watchEffect(() => {
    const value = detail()?.trim()
    document.title = value ? `${value} · ${routeBase}` : routeBase
  })
}
