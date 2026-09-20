import { computed, ref, watch, type Ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { slicePage } from '../pagination'

/**
 * 客户端分页：对全量数组切片，页码与 ?page= 查询参数双向同步
 * （第 1 页不写入参数，保持默认 URL 干净；浏览器前进/后退可恢复页码）。
 * 数据源变化（筛选/重载）时自动收敛到有效页码。
 */
export function usePagination<T>(source: Ref<T[]>, pageSize: number) {
  const route = useRoute()
  const router = useRouter()

  function pageFromQuery(): number {
    const raw = Number(route.query.page)
    return Number.isInteger(raw) && raw > 1 ? raw : 1
  }

  const page = ref(pageFromQuery())
  const pageCount = computed(() =>
    Math.max(1, Math.ceil(source.value.length / pageSize)),
  )
  const paged = computed(() => slicePage(source.value, page.value, pageSize))

  watch(pageCount, (count) => {
    if (page.value > count) page.value = count
  })
  watch(page, (value) => {
    const next = value > 1 ? String(value) : undefined
    if ((route.query.page as string | undefined) !== next)
      void router.replace({ query: { ...route.query, page: next } })
  })
  watch(
    () => route.query.page,
    (value) => {
      const raw = Number(value)
      const target =
        Number.isInteger(raw) && raw > 0
          ? Math.min(raw, pageCount.value)
          : 1
      if (target !== page.value) page.value = target
    },
  )

  return { page, pageCount, paged }
}
