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
    area.value = text
    area.setAttribute('readonly', '')
    // 移出视口但保持可选中，避免页面滚动跳动。
    area.style.position = 'fixed'
    area.style.top = '0'
    area.style.left = '-9999px'
    area.style.opacity = '0'
    document.body.append(area)
    area.select()
    area.setSelectionRange(0, text.length)
    const ok = document.execCommand('copy')
    area.remove()
    return ok
  } catch {
    return false
  }
}
