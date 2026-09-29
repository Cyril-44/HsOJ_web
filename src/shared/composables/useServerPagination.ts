import { computed, ref, watch, type Ref } from 'vue'
import { PAGE_SIZES, type PageKind } from '../pagination'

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
}) {
  const pageSize = PAGE_SIZES[options.kind]
  const page = ref(1)
  const total = ref(0)
  const items = ref<Item[]>([]) as Ref<Item[]>
  const isLoading = ref(false)
  const hasError = ref(false)
  const pageCount = computed(() => Math.max(1, Math.ceil(total.value / pageSize)))
  /** 请求代际：快速连续翻页/筛选时，晚到的旧响应直接丢弃。 */
  let generation = 0

  async function load(targetPage = page.value) {
    const run = ++generation
    isLoading.value = true
    hasError.value = false
    try {
      const result = await options.fetchPage(targetPage, pageSize)
      if (run !== generation) return
      items.value = result.items
      total.value = result.total
      // 越界（如刚删除最后一条）收敛到末页。
      if (result.items.length === 0 && result.total > 0 && targetPage > 1) {
        page.value = Math.max(1, Math.ceil(result.total / pageSize))
        return load(page.value)
      }
      page.value = targetPage
    } catch {
      if (run === generation) hasError.value = true
    } finally {
      if (run === generation) isLoading.value = false
    }
  }

  function go(target: number) {
    if (target < 1 || target > pageCount.value || target === page.value) return
    void load(target)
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

  return { page, pageSize, total, items, isLoading, hasError, pageCount, load, go }
}
