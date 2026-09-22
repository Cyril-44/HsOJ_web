import { ref, type Ref } from 'vue'
import type { ProblemDetail } from './types'
import { templateFor } from './problem-languages'

/**
 * 语言切换 × 模板回填：新语言有模板且编辑器为空/仍是旧模板时直接回填；
 * 已有用户修改时弹确认（避免覆盖代码）。confirm/cancel 配合 ConfirmDialog。
 */
export function useLanguageTemplate(
  problem: () => ProblemDetail | null,
  source: Ref<string>,
  languageRef: Ref<string>,
) {
  /** 当前编辑器内容对应的模板（用于判断"用户未修改"）。 */
  const lastTemplate = ref(source.value)
  const confirmVisible = ref(false)
  let pendingRef: string | null = null
  let previousRef = ''

  function apply(next: string) {
    const template = templateFor(problem(), next)
    if (template !== undefined) {
      source.value = template
      lastTemplate.value = template
    }
    languageRef.value = next
  }

  /**
   * 请求切换到 next。返回 true 表示已应用；返回 false 表示弹出了
   * 确认窗（languageRef 未变，等 confirm/cancel）。
   */
  function switchTo(next: string): boolean {
    if (next === languageRef.value) return true
    const template = templateFor(problem(), next)
    const unchanged =
      !source.value.trim() || source.value === lastTemplate.value
    if (template === undefined || unchanged) {
      apply(next)
      return true
    }
    previousRef = languageRef.value
    pendingRef = next
    confirmVisible.value = true
    return false
  }

  function confirm() {
    if (pendingRef) apply(pendingRef)
    pendingRef = null
    confirmVisible.value = false
  }

  function cancel() {
    languageRef.value = previousRef
    pendingRef = null
    confirmVisible.value = false
  }

  /** 400 语言门禁：回退到允许列表第一项（无模板不回填）。 */
  function fallbackTo(next: string) {
    apply(next)
    const template = templateFor(problem(), next)
    if (template !== undefined) {
      source.value = template
      lastTemplate.value = template
    }
  }

  return { lastTemplate, confirmVisible, switchTo, confirm, cancel, fallbackTo }
}
