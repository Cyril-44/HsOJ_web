/** 将源码字节数格式化为 KB 字符串（如 1.25 KB）；无有效长度时返回 '—'。 */
export function formatCodeLengthKb(bytes: number | undefined | null): string {
  if (bytes === undefined || bytes === null || !Number.isFinite(bytes) || bytes <= 0) {
    return '—'
  }
  return `${(bytes / 1024).toFixed(2)} KB`
}
