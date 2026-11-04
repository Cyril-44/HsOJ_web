import { watch, onScopeDispose, type Ref } from 'vue'

/**
 * 服务端搜索输入的防抖：任一源静止 delay 毫秒后触发回调（回到第 1 页重新搜索）。
 * 作用域销毁时自动清理定时器。
 */
export function useDebouncedSearch(
  sources: Ref<string> | Array<Ref<string>>,
  delay: number,
  onSearch: () => void,
): { cancel: () => void } {
  let timer: ReturnType<typeof setTimeout> | undefined
  const cancel = () => {
    if (timer !== undefined) clearTimeout(timer)
    timer = undefined
  }
  watch(
    sources,
    () => {
      cancel()
      timer = setTimeout(() => {
        timer = undefined
        onSearch()
      }, delay)
    },
    { flush: 'sync' },
  )
  onScopeDispose(cancel)
  return { cancel }
}
