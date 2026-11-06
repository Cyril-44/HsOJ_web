/**
 * 复制文本到剪贴板：优先异步 Clipboard API；在内网 http 等非安全上下文
 * （navigator.clipboard 不可用或被权限拒绝）降级为临时 textarea +
 * execCommand('copy')。返回是否成功，调用方据此提示。
 */
export async function copyText(text: string): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      // 权限拒绝等场景继续走降级路径。
    }
  }
  try {
    const area = document.createElement('textarea')
    const activeElement = document.activeElement
    const activeDialog = activeElement?.closest('dialog[open]')
    const dialog =
      activeDialog instanceof HTMLDialogElement
        ? activeDialog
        : Array.from(document.querySelectorAll('dialog[open]')).at(-1)
    const previousSelection =
      activeElement instanceof HTMLInputElement ||
      activeElement instanceof HTMLTextAreaElement
        ? ([activeElement.selectionStart, activeElement.selectionEnd] as const)
        : null
    area.value = text
    area.setAttribute('readonly', '')
    // 移出视口但保持可选中，避免页面滚动跳动。
    area.style.position = 'fixed'
    area.style.top = '0'
    area.style.left = '-9999px'
    area.style.opacity = '0'
    ;(dialog ?? document.body).append(area)
    try {
      area.focus()
      area.select()
      area.setSelectionRange(0, text.length)
      return document.execCommand('copy')
    } finally {
      area.remove()
      try {
        if (activeElement instanceof HTMLElement && activeElement.isConnected) {
          activeElement.focus({ preventScroll: true })
          if (
            previousSelection &&
            previousSelection[0] !== null &&
            previousSelection[1] !== null &&
            (activeElement instanceof HTMLInputElement ||
              activeElement instanceof HTMLTextAreaElement)
          ) {
            activeElement.setSelectionRange(...previousSelection)
          }
        }
      } catch {
        // Restoration must not turn a successful copy into a failure.
      }
    }
  } catch {
    return false
  }
}
