/** 与 openapi.yaml ContestFormat 枚举一致。 */
export type ContestFormat = 'fully_open' | 'csp' | 'noi' | 'acm' | 'cf'

export type ContestScoreBasis = 'best' | 'last'

export type ContestScoreboardVisibility = 'live' | 'hidden' | 'frozen'

/** 比赛题目（赛内以 label 寻址）。 */
export type ContestProblem = {
  label: string
  problemSlug: string
  points?: number
  maxSubmissions?: number
}

/** 与 openapi ContestRules 对齐。 */
export type ContestRules = {
  permissions?: {
    assignPermissions?: boolean
    sitewide?: boolean
    manage: boolean
    readProblems: boolean
    submit: boolean
    scoreboard: boolean
    registered: boolean
    batchTest?: boolean
  }
  description?: string
  penaltyMode?: 'score' | 'submission_lock'
  id: string
  teamId?: string
  name: string
  slug?: string
  startsAt: string
  endsAt: string
  format: ContestFormat
  sitewide?: boolean
  aclRevisionId?: string
  configVersion?: number
  scoreBasis: ContestScoreBasis
  scoreboardVisibility: ContestScoreboardVisibility
  ownScoreVisible: boolean
  freezeMinutes?: number
  scoreboardUnfrozenAt?: string | null
  penaltyMinutes?: number
  maxSubmissionsPerProblem?: number
  problems: ContestProblem[]
  createdBy: string
  createdAt: string
  deletedAt?: string | null
}

export type ContestBatchStatus =
  'preparing' | 'queued' | 'running' | 'done' | 'failed' | 'terminated'
export type ContestBatchPreparation = {
  phase:
    | 'waiting'
    | 'receiving'
    | 'downloading'
    | 'parsing'
    | 'building'
    | 'committing'
  completed?: number
  total?: number
  bytes?: number
  totalBytes?: number
  fileIndex?: number
  fileCount?: number
  error?: { code: string; message: string; details?: unknown }
}
export type ContestBatchSkipReason =
  | 'unsupported_file'
  | 'source_too_large'
  | 'unmatched_problem'
  | 'invalid_layout'
  | 'invalid_contestant'
  | 'duplicate_source'
  | 'ambiguous_contestant'

type ContestBatchLogBase = {
  cursor: number
  contestant: string
  label: string
  submissionId?: string
  verdict: string
  score: number
  maxScore: number
  finishedAt: string
}

export type ContestBatchLog =
  | (ContestBatchLogBase & { kind: 'result' })
  | {
      cursor: number
      kind: 'skipped'
      path: string
      reason: ContestBatchSkipReason
      finishedAt: string
    }

export type ContestBatchProblemProgress = {
  label: string
  completed: number
  running: number
  total: number
}

export const batchLogPageSizes = [20, 50, 100, 200] as const
export type BatchLogPageSize = (typeof batchLogPageSizes)[number]

export type BatchReadQuery =
  | { view: 'standings'; page: number; sort: string; order: 'asc' | 'desc' }
  | {
      view: 'logs'
      page: number
      pageSize: BatchLogPageSize
      snapshot?: number
    }

export type ContestBatchEntryResult = {
  rank: number
  contestant: string
  label: string
  submissionId?: string
  status: string
  verdict: string
  score: number
  maxScore: number
  finishedAt?: string | null
}

export type ContestBatch = {
  id: string
  contestId: string
  name?: string
  ownerName?: string
  contestTitle?: string
  createdAt: string
  totalContestants: number
  remainingContestants: number
  totalSolutions: number
  remainingSolutions: number
  totalProblems: number
  remainingProblems: number
  status: ContestBatchStatus
  terminatedAt?: string | null
  canTerminate?: boolean
  preparation?: ContestBatchPreparation
  problemLabels?: string[]
  problemProgress?: ContestBatchProblemProgress[]
  activePrograms: Array<{
    contestant: string
    label: string
    submissionId?: string
    phase: string
    completed: number
    total: number
    startedAt?: string | null
  }>
  entries?: ContestBatchEntryResult[]
  skippedCount: number
  logs: ContestBatchLog[]
  logPage?: {
    page: number
    pageSize: BatchLogPageSize
    total: number
    snapshot: number
  }
}

export type ContestBatchPage = {
  maxUploadBytes: number
  items: ContestBatch[]
  total: number
  page: number
  pageSize: number
}

export type ContestListQuery = {
  problemSlug?: string
  page?: number
  pageSize?: number
  q?: string
  sort?: 'createdAt' | 'startsAt'
  order?: 'asc' | 'desc'
  teamId?: string
  /** 「我放出的」（designed）。 */
  ownerId?: string
  /** 「我参加的」（designed）。 */
  participantId?: string
  limit?: number
  cursor?: string
}

export type ContestListResult = {
  total: number
  page?: number
  pageSize?: number
  items: ContestRules[]
  nextCursor?: string
}

export type ContestCreateRequest = {
  description?: string
  penaltyMode?: 'score' | 'submission_lock'
  teamId?: string
  name: string
  slug?: string
  startsAt: string
  endsAt: string
  format: ContestFormat
  freezeMinutes?: number
  penaltyMinutes?: number
  maxSubmissionsPerProblem?: number
  problems: ContestProblem[]
}

export type ContestUpdateRequest = Partial<
  Omit<ContestCreateRequest, 'teamId' | 'slug'>
> & { expectedRevision: number; reason: string }

export type ContestSubmitRequest = {
  problemLabel: string
  language: string
  source: string
  partnerSource?: string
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
  submissionId?: string
  runtimeMs: number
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
  runtimeMs: number
  rank: number
  userId: string
  displayName?: string
  isVirtual?: boolean
  virtualParticipationId?: string
  totalScore?: number
  solvedCount?: number
  penaltyMinutes?: number
  problems: ScoreboardProblemEntry[]
}

export type VirtualParticipationStatus =
  'upcoming' | 'running' | 'ended' | 'canceled'

export type VirtualParticipation = {
  id: string
  contestId: string
  userId: string
  startsAt: string
  endsAt: string
  createdAt: string
  canceledAt?: string | null
  status: VirtualParticipationStatus
  contestName: string
  contestFormat: ContestFormat
  contestDurationSeconds: number
}

export type VirtualScoreboardMeta = {
  id: string
  startsAt: string
  endsAt: string
  elapsedSeconds: number
  totalSeconds: number
  status: VirtualParticipationStatus
}

export type Scoreboard = {
  contestId: string
  format: ContestFormat
  generatedAt: string
  freeze: ScoreboardFreeze
  virtual?: VirtualScoreboardMeta
  entries: ScoreboardEntry[]
}

export type ContestGrant = Omit<
  import('../problem/types').ProblemGrant,
  'problemId' | 'permission'
> & { contestId: string; permission: 'view' | 'edit' | 'batch_test' }
export type ContestACLRevision = Omit<
  import('../problem/types').ProblemACLRevision,
  'items'
> & { items: ContestGrant[] }
export type ContestACLChange = Omit<
  import('../problem/types').BatchProblemGrants,
  'permissions'
> & { permissions?: ('view' | 'edit' | 'batch_test')[] }
export type ContestInvitation = {
  id: string
  contestId: string
  revision: number
  disabled: boolean
  expiresAt?: string | null
  createdBy: string
  createdAt: string
}
export type ContestInvitationChange = {
  expectedRevision?: number
  password?: string
  disabled?: boolean
  expiresAt?: string | null
  reason: string
}
export type ContestInvitationPreview = Pick<
  ContestRules,
  'name' | 'format' | 'startsAt' | 'endsAt'
> & { id: string; contestId: string }

export type ContestInvitationRevision = Pick<
  ContestInvitation,
  'revision' | 'disabled' | 'expiresAt'
> & { id: string; changedBy: string; createdAt: string; reason: string }

export type ContestConfig = Pick<
  ContestRules,
  | 'name'
  | 'description'
  | 'startsAt'
  | 'endsAt'
  | 'format'
  | 'scoreBasis'
  | 'scoreboardVisibility'
  | 'ownScoreVisible'
  | 'freezeMinutes'
  | 'scoreboardUnfrozenAt'
  | 'penaltyMinutes'
  | 'penaltyMode'
  | 'maxSubmissionsPerProblem'
  | 'problems'
>
export type ContestConfigRevision = {
  id: string
  contestId: string
  revision: number
  config: ContestConfig
  changedBy: string
  reason: string
  createdAt: string
}
export type ContestConfigHistoryPage = {
  items: Array<Omit<ContestConfigRevision, 'config'>>
  total: number
  page: number
  pageSize: number
}

export type ScorePrefixSuffixPoint = {
  score: number
  count: number
  percent: number
  prefixCount: number
  prefixPercent: number
  suffixCount: number
  suffixPercent: number
}

export type ContestScoreBucket = {
  key: string
  label: string
  minScore: number
  maxScore: number
  count: number
  percent: number
  prefixCount: number
  prefixPercent: number
  suffixCount: number
  suffixPercent: number
}

export type ContestSummaryStatistics = {
  contestantCount: number
  problemCount: number
  maxTotalScore: number
  averageScore: number
  medianScore: number
  highestScore: number
  lowestScore: number
  stdDev: number
  fullScoreCount: number
  nonZeroCount: number
  p25: number
  p50: number
  p75: number
  p90: number
}

export type ContestProblemStatistics = {
  label: string
  problemSlug?: string
  maxScore: number
  submittedCount: number
  solvedCount: number
  fullScoreCount: number
  nonZeroCount: number
  averageScore: number
  medianScore: number
  highestScore: number
  lowestScore: number
  solveRate: number
  nonZeroRate: number
  prefixSuffix: ScorePrefixSuffixPoint[]
  buckets: ContestScoreBucket[]
}

export type ContestStatisticsCell = {
  label: string
  score: number
  maxScore: number
  status?: string
  verdict?: string
  isSolved: boolean
  attempts?: number
  runtimeMs?: number
  penaltyMinutes?: number
  submissionId?: string
  frozen?: boolean
}

export type ContestStatisticsRow = {
  rank: number
  contestantKey: string
  userId?: string
  displayName: string
  totalScore: number
  solvedCount: number
  penaltyMinutes: number
  runtimeMs: number
  problems: ContestStatisticsCell[]
}

export type ContestStatistics = {
  contestId: string
  contestName: string
  format: ContestFormat
  source: 'official' | 'batch'
  batchId?: string
  batchStatus?: ContestBatchStatus
  generatedAt: string
  freeze?: ScoreboardFreeze
  summary: ContestSummaryStatistics
  problems: ContestProblemStatistics[]
  contestants: ContestStatisticsRow[]
  totalPrefixSuffix: ScorePrefixSuffixPoint[]
  totalBuckets: ContestScoreBucket[]
  languages: import('../problem/types').ProblemLanguageStat[]
}
