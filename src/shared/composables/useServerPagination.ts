import { computed, getCurrentScope, onScopeDispose, ref, watch, type Ref } from 'vue'
import type { RouteLocationNormalizedLoaded, Router } from 'vue-router'
import { PAGE_SIZES, type PageKind } from '../pagination'

export function parsePageQuery(value: unknown): number {
  const raw = Array.isArray(value) ? value[0] : value
  if (typeof raw !== 'string' || !/^[1-9]\d*$/.test(raw)) return 1
  const parsed = Number(raw)
  return Number.isSafeInteger(parsed) ? parsed : 1
}

/**
 * 服务端分页：每次只请求一页（page/pageSize 由服务端切片并返回 total）。
 * 页码/筛选变化触发重新拉取；筛选变化自动回到第 1 页。
 */
export function useServerPagination<Item>(options: {
  kind: PageKind
  /** 拉取一页；应携带当前筛选参数。返回该页条目与匹配总数。 */
  fetchPage: (page: number, pageSize: number) => Promise<{ items: Item[]; total: number }>
  /** 筛选签名：变化时回第 1 页并重拉（null = 不自动监听）。 */
  filterSignature?: Ref<string | number | object | null>
  /** Opt-in URL state; callers without it remain router-independent. */
  urlSync?: {
    route: RouteLocationNormalizedLoaded
    router: Router
    key?: string
    watchPageQuery?: boolean
  }
}) {
  const pageSize = PAGE_SIZES[options.kind]
  const pageKey = options.urlSync?.key ?? 'page'
  const initialPage = options.urlSync
    ? parsePageQuery(options.urlSync.route.query[pageKey])
    : 1
  const page = ref(initialPage)
  const total = ref(0)
  const items = ref<Item[]>([]) as Ref<Item[]>
  const isLoading = ref(false)
  const hasError = ref(false)
  const pageCount = computed(() => Math.max(1, Math.ceil(total.value / pageSize)))
  /** 请求代际：快速连续翻页/筛选时，晚到的旧响应直接丢弃。 */
  let generation = 0
  let disposed = false
  if (getCurrentScope()) {
    onScopeDispose(() => {
      disposed = true
      generation += 1
    })
  }

  function syncPageUrl(targetPage: number, mode: 'push' | 'replace') {
    const urlSync = options.urlSync
    if (disposed || !urlSync) return
    const value = String(targetPage)
    const current = urlSync.route.query[pageKey]
    if (current === value) return
    const query = { ...urlSync.route.query, [pageKey]: value }
    const location = {
      path: urlSync.route.path,
      query,
      hash: urlSync.route.hash,
    }
    void (mode === 'push'
      ? urlSync.router.push(location)
      : urlSync.router.replace(location))
  }

  async function load(
    targetPage = page.value,
    historyMode: 'push' | 'replace' = 'replace',
    syncUrl = true,
  ) {
    if (disposed) return
    const normalizedTarget = Number.isSafeInteger(targetPage)
      ? Math.max(1, targetPage)
      : 1
    page.value = normalizedTarget
    if (syncUrl) syncPageUrl(normalizedTarget, historyMode)
    const run = ++generation
    isLoading.value = true
    hasError.value = false
    try {
      const result = await options.fetchPage(normalizedTarget, pageSize)
      if (disposed || run !== generation) return
      total.value = result.total
      const lastPage = Math.max(1, Math.ceil(result.total / pageSize))
      // Clamp any stale/deep-linked page, including an empty result set.
      if (normalizedTarget > lastPage) {
        page.value = lastPage
        return load(lastPage)
      }
      items.value = result.items
    } catch {
      if (!disposed && run === generation) hasError.value = true
    } finally {
      if (!disposed && run === generation) isLoading.value = false
    }
  }

  if (options.filterSignature) {
    watch(
      options.filterSignature,
      () => {
        page.value = 1
        void load(1)
      },
      // 调用方在 onMounted 后自行首次加载时可跳过立即触发。
      { immediate: false },
    )
  }

  if (options.urlSync && options.urlSync.watchPageQuery !== false) {
    watch(
      () => options.urlSync!.route.query[pageKey],
      (value) => {
        const target = parsePageQuery(value)
        if (target === page.value) {
          if (value !== String(target)) syncPageUrl(target, 'replace')
          return
        }
        void load(target)
      },
    )
  }

  function go(target: number) {
    if (disposed) return
    if (target < 1 || target > pageCount.value || target === page.value) return
    void load(target, 'push')
  }

  return { page, pageSize, total, items, isLoading, hasError, pageCount, load, go }
}
