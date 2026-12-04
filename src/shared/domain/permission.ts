import { ROLE_DEFAULT_PERMISSIONS } from './role-catalog'
import type { PermissionCode, PermissionVerdict } from './types'

/** Site-only explicit grants used for cross-domain discovery. */
export function hasSitePermission(
  allow: readonly PermissionCode[] | null | undefined,
  deny: readonly PermissionCode[] | null | undefined,
  code: PermissionCode,
): boolean {
  if (deny?.includes(code)) return false
  return allow?.includes(code) ?? false
}

export type PermissionOverrides = {
  allow?: readonly PermissionCode[] | null
  deny?: readonly PermissionCode[] | null
}

export function mergePermissionOverrides(
  ...sources: PermissionOverrides[]
): PermissionOverrides {
  const decisions = new Map<PermissionCode, 'allow' | 'deny'>()
  for (const source of sources) {
    const denied = new Set(source.deny ?? [])
    const allowed = new Set(source.allow ?? [])
    for (const code of new Set([...allowed, ...denied])) {
      if (denied.has(code)) decisions.set(code, 'deny')
      else decisions.set(code, 'allow')
    }
  }
  return {
    allow: [...decisions].flatMap(([code, decision]) => decision === 'allow' ? [code] : []),
    deny: [...decisions].flatMap(([code, decision]) => decision === 'deny' ? [code] : []),
  }
}

/**
 * 单权限判定（纯函数）：
 * 1. 未登录 → 一律拒绝（anonymous）；
 * 2. deny 覆盖优先级最高（管理员「独立关闭跟帖权限」即写入 deny）；
 * 3. allow 覆盖次之（为受限角色单独开权限）；
 * 4. 否则回落到角色默认基线（继承）。
 */
export function resolvePermission(
  code: PermissionCode,
  role: RoleLike,
  overrides: PermissionOverrides = {},
  options: { isAuthenticated?: boolean } = {},
): PermissionVerdict {
  if (!options.isAuthenticated) {
    return { code, granted: false, source: 'anonymous' }
  }
  if (overrides.deny?.includes(code)) {
    return { code, granted: false, source: 'override' }
  }
  if (overrides.allow?.includes(code)) {
    return { code, granted: true, source: 'override' }
  }
  const granted = ROLE_DEFAULT_PERMISSIONS[role].includes(code)
  return { code, granted, source: 'role' }
}

type RoleLike = keyof typeof ROLE_DEFAULT_PERMISSIONS

export function checkPermissions(
  codes: readonly PermissionCode[],
  role: RoleLike,
  overrides: PermissionOverrides = {},
  options: { isAuthenticated?: boolean; mode?: 'all' | 'any' } = {},
): boolean {
  const mode = options.mode ?? 'all'
  const results = codes.map((code) =>
    resolvePermission(code, role, overrides, options).granted,
  )
  return mode === 'any' ? results.some(Boolean) : results.every(Boolean)
}

/**
 * 计算某个用户在该域内「最终生效」的权限集合与被覆盖拒绝的集合，
 * 用于 UI 上展示「有效权限」以及标注哪些是被管理员覆盖的。
 */
export function effectivePermissions(
  role: RoleLike,
  overrides: PermissionOverrides = {},
  options: { isAuthenticated?: boolean } = {},
): { granted: Set<PermissionCode>; deniedByOverride: Set<PermissionCode> } {
  const granted = new Set<PermissionCode>()
  const deniedByOverride = new Set<PermissionCode>()
  const roleCodes = ROLE_DEFAULT_PERMISSIONS[role]
  if (!options.isAuthenticated) {
    return { granted, deniedByOverride }
  }
  for (const code of overrides.deny ?? []) deniedByOverride.add(code)
  for (const code of roleCodes) {
    if (!deniedByOverride.has(code)) granted.add(code)
  }
  for (const code of overrides.allow ?? []) {
    if (!deniedByOverride.has(code)) granted.add(code)
  }
  return { granted, deniedByOverride }
}

/** 权限编辑弹窗内每个权限位的三态草稿值。 */
export type PermissionDraftValue = 'inherit' | 'allow' | 'deny'
export type PermissionDraft = Record<string, PermissionDraftValue>

export function emptyDraft(): PermissionDraft {
  return {}
}

/**
 * 三态草稿 → 后端 BatchPermissionUpdate 的 allow/deny/clear 数组。
 * `previous` 用于计算 clear：只有「原本存在覆盖、现在改回继承」的权限需要
 * 显式 clear，纯继承位的 clear 是无害的 no-op，为省流量不发送。
 */
export function buildPermissionUpdate(
  userId: string,
  draft: PermissionDraft,
  previous?: PermissionOverrides,
): { userId: string; allow: PermissionCode[]; deny: PermissionCode[]; clear: PermissionCode[] } {
  const allow: PermissionCode[] = []
  const deny: PermissionCode[] = []
  const clear: PermissionCode[] = []
  for (const [rawCode, value] of Object.entries(draft)) {
    if (value === 'inherit') {
      if (previous?.allow?.includes(rawCode as PermissionCode)) {
        clear.push(rawCode as PermissionCode)
      } else if (previous?.deny?.includes(rawCode as PermissionCode)) {
        clear.push(rawCode as PermissionCode)
      }
      continue
    }
    if (value === 'allow') allow.push(rawCode as PermissionCode)
    if (value === 'deny') deny.push(rawCode as PermissionCode)
  }
  return { userId, allow, deny, clear }
}

/** 「一键关停讨论」Preset：禁言发帖与跟帖（保留浏览）。 */
export const DISCUSSION_SHUTDOWN_CODES: readonly PermissionCode[] = [
  'discussion.create',
  'discussion.reply',
]

/** 判断一条覆盖记录是否构成「讨论已被关停」。 */
export function isDiscussionShutDown(overrides: PermissionOverrides): boolean {
  return DISCUSSION_SHUTDOWN_CODES.every((code) =>
    overrides.deny?.includes(code),
  )
}
