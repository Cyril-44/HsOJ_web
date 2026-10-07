import { onScopeDispose, watchEffect } from 'vue'

/**
 * 页面标题详情（模块级单例）：路由 afterEach 写入基础标题（meta.title），
 * 页面加载到实体后调用 usePageTitle(() => 名称) 登记详情；标题始终为
 * 「详情 · 基础标题」。afterEach 重写基础标题（含 ?branch= 等 query 变化
 * 触发的 replace）时会带上已登记的详情，页面卸载自动清除。
 */
const state = { base: 'HsOJ', detail: '' }

function render() {
  document.title = state.detail ? `${state.detail} · ${state.base}` : state.base
}

/** 路由 afterEach 调用：更新基础标题并保留已登记的详情。 */
export function applyRouteTitle(base: string) {
  state.base = base
  render()
}

export function usePageTitle(source: () => string | null | undefined) {
  watchEffect(() => {
    state.detail = source()?.trim() ?? ''
    render()
  })
  onScopeDispose(() => {
    state.detail = ''
    render()
  })
}
