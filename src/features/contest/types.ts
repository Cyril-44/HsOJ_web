/** 与 openapi.yaml ContestFormat 枚举一致。 */
export type ContestFormat = 'fully_open' | 'csp' | 'noi' | 'acm'

export type Contest = {
  id: string
  name: string
  startsAt: string
  endsAt?: string
  format?: ContestFormat
  /** ACM 封榜时长（分钟）；封榜窗口 = [endsAt - freezeMinutes, 解封时刻)。 */
  freezeMinutes?: number
  /** 手动解封时刻（管理员解封后榜单恢复实时）。 */
  scoreboardUnfrozenAt?: string | null
  domainId?: string
}

export type ContestSubmitRequest = {
  problemLabel: string
  language: string
  source: string
  openSource?: boolean
  teamId?: string
  reason?: string
}

export type ScoreboardFreeze = {
  isFrozen: boolean
  freezeStartedAt?: string | null
  unfrozenAt?: string | null
  /** 管理员/赛事管理视角：封榜期间依然看到实时榜。 */
  bypassed?: boolean
}

export type ScoreboardProblemEntry = {
  label: string
  score: number
  isSolved?: boolean
  attempts?: number
  penaltyMinutes?: number
  firstSolvedAt?: string | null
  /** ACM 封榜期间变动的格子被遮蔽。 */
  frozen?: boolean
}

export type ScoreboardEntry = {
  rank: number
  userId: string
  displayName?: string
  totalScore?: number
  solvedCount?: number
  penaltyMinutes?: number
  problems: ScoreboardProblemEntry[]
}

export type Scoreboard = {
  contestId: string
  format: ContestFormat
  generatedAt: string
  freeze: ScoreboardFreeze
  entries: ScoreboardEntry[]
}

/** 后端 403 scoreboard_hidden 等错误码（error.code）。 */
export type ScoreboardErrorCode =
  | 'scoreboard_hidden'
  | 'domain_visibility_denied'
  | (string & {})
