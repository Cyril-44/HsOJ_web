import type { ContestFormat } from './types'

/**
 * 赛制策略（纯函数，可单测）：把「赛制 + 时间窗」翻译成 UI 行为——
 * 榜单可见性、轮询间隔、封榜状态。API 返回的 ScoreboardFreeze 是服务端
 * 真值，这里的预判用于首屏渲染与轮询调度（避免每次都打接口再决定）。
 */

export type BoardVisibility =
  /** 完整榜单实时可见（fully_open / acm / 管理员视角）。 */
  | 'live'
  /** 赛制隐藏榜单，赛后开放（csp）。 */
  | 'hidden-until-end'
  /** 参赛者只能看自己的成绩（noi 参赛者视角；榜单入口隐藏）。 */
  | 'own-only'

export type ScoreboardTiming = {
  startsAt: string
  endsAt: string
  /** ACM：封榜分钟数；封榜窗口 = [endsAt - freezeMinutes, 解封时刻)。 */
  freezeMinutes?: number
  /** 管理员手动解封时刻。缺省时比赛结束后自动视为解封。 */
  unfrozenAt?: string | null
}

export type ScoreboardPolicy = {
  visibility: BoardVisibility
  /** null 表示不轮询（榜单被隐藏或封榜暂停更新）。 */
  refreshIntervalMs: number | null
  isFrozen: boolean
  /** 比赛是否已结束（csp 赛后放榜判断）。 */
  isEnded: boolean
}

export const LIVE_REFRESH_MS: Record<ContestFormat, number> = {
  fully_open: 15_000,
  acm: 30_000,
  cf: 30_000,
  noi: 30_000,
  csp: 60_000,
}

function isBefore(now: Date, iso?: string | null): boolean {
  if (!iso) return false
  return now.getTime() < new Date(iso).getTime()
}

export function scoreboardPolicy(
  format: ContestFormat,
  timing: ScoreboardTiming,
  options: { isManager?: boolean; now?: Date } = {},
): ScoreboardPolicy {
  const now = options.now ?? new Date()
  const isManager = options.isManager ?? false
  const isStarted = !isBefore(now, timing.startsAt)
  const isEnded = now.getTime() >= new Date(timing.endsAt).getTime()
  const unfrozenAt = timing.unfrozenAt ?? timing.endsAt
  const frozenStartMs =
    timing.freezeMinutes !== undefined
      ? new Date(timing.endsAt).getTime() - timing.freezeMinutes * 60_000
      : null
  const inFreezeWindow =
    frozenStartMs !== null &&
    now.getTime() >= frozenStartMs &&
    isBefore(now, unfrozenAt)

  switch (format) {
    case 'fully_open':
      // 全程实时榜：突出最高分与最早通过时间。
      return {
        visibility: 'live',
        refreshIntervalMs: isEnded ? null : LIVE_REFRESH_MS.fully_open,
        isFrozen: false,
        isEnded,
      }
    case 'csp':
      // Managers have a live board; participants wait until the end.
      if (!isEnded && !isManager) {
        return {
          visibility: 'hidden-until-end',
          refreshIntervalMs: null,
          isFrozen: false,
          isEnded,
        }
      }
      return {
        visibility: 'live',
        refreshIntervalMs: isEnded ? null : LIVE_REFRESH_MS.csp,
        isFrozen: false,
        isEnded,
      }
    case 'noi':
      // 参赛者看不到总榜（单题得分在提交页实时反馈）；管理员可见实时榜。
      if (isStarted && !isEnded && !isManager) {
        return {
          visibility: 'own-only',
          refreshIntervalMs: null,
          isFrozen: false,
          isEnded,
        }
      }
      return {
        visibility: 'live',
        refreshIntervalMs: isEnded ? null : LIVE_REFRESH_MS.noi,
        isFrozen: false,
        isEnded,
      }
    case 'cf':
    case 'acm':
      // 标准气球榜：封榜窗口内普通视角暂停实时更新、格子遮蔽；
      // 管理员（freeze.bypassed）始终实时。
      return {
        visibility: 'live',
        refreshIntervalMs:
          isEnded || (inFreezeWindow && !isManager)
            ? null
            : LIVE_REFRESH_MS.acm,
        isFrozen: inFreezeWindow,
        isEnded,
      }
  }
}

/** ACM 罚时展示：120 → "2:00"（h:mm）。 */
export function formatPenaltyMinutes(minutes: number): string {
  const safe = Math.max(0, Math.floor(minutes))
  const hours = Math.floor(safe / 60)
  const mins = safe % 60
  return `${hours}:${String(mins).padStart(2, '0')}`
}

/** NOI 剩余次数文案，例如 used=3 / limit=10 → "3/10"。 */
export function formatSubmissionUsage(
  used: number,
  limit: number | undefined,
): string {
  if (limit === undefined) return `${used}/∞`
  return `${Math.min(used, limit)}/${limit}`
}
