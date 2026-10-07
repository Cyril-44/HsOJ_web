/**
 * 分数展示：最多两位小数，四舍五入，并去掉四舍五入后末尾多余的 0
 * 与多余的小数点（30 → "30"，33.335 → "33.34"，0.5 → "0.5"）。
 */
export function formatScore(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '0'
  const rounded = Math.round(value * 100) / 100
  return String(Number(rounded.toFixed(2)))
}
