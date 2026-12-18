import type { JudgeConfig } from './judge-config'
import type { Locale } from '../../shared/i18n/types'

export type RevisionState = 'draft' | 'active' | 'retracted'
export type ProblemBankKind = 'local' | 'remote'
export type TestCaseType =
  'traditional' | 'interactive' | 'communication' | 'output_only'
export type GrantSubjectKind = 'user' | 'team' | 'sitewide'
export type ProblemGrantPermission = 'view' | 'edit'
export type GrantEffect = 'allow' | 'deny'
/** 出题人指定的难度：整数，越大越难；0/缺省 = 未评级（TopCoder 约定 1..5）。 */
export type ProblemDifficulty = number
/** 当前用户对题目的通过状态：solved=至少一次 AC，attempted=提交过但未 AC。 */
export type ProblemMyStatus = 'solved' | 'attempted'

export type ProblemBank = {
  id: string
  slug: string
  displayName: string
  kind: ProblemBankKind
  adapter: string
  endpoint?: string
  isPrimary: boolean
  isEnabled: boolean
  config?: Record<string, unknown>
  createdAt: string
  updatedAt: string
}

export type ProblemBankInput = {
  slug: string
  displayName: string
  kind?: ProblemBankKind
  adapter?: string
  endpoint?: string
  isEnabled?: boolean
  config?: Record<string, unknown>
  reason?: string
}

export type ProblemBankUpdate = {
  displayName?: string
  isEnabled?: boolean
  reason: string
}

export type ProblemType = {
  code: 'traditional' | 'interactive' | 'communication' | 'output_only'
  displayName: string
  executorKind: string
  configurationSchema: Record<string, unknown>
  isEnabled: boolean
}

export type StatementMode = 'standard' | 'markdown' | 'pdf' | 'custom'
export type StatementSample = {
  input: string
  output: string
  explanation?: string
}
export type StatementSection =
  | { type: 'markdown'; title?: string; markdown?: string }
  | { type: 'pdf'; title?: string; pdfFileId: string }
  | { type: 'sample'; title?: string; sample: StatementSample }

/**
 * 题面分支：自定义命名的题面版本（Default-中文 / AI-中译英-20260930 /
 * PDF版…）。branch 为唯一键；language 为可选语言提示（zh-CN/en-US），
 * 供 AI 翻译定向，不参与展示。
 */
export type LocalizedContent = {
  statementMode?: StatementMode
  samples?: StatementSample[]
  constraints?: string
  pdfFileId?: string
  sections?: StatementSection[]
  branch: string
  language?: string
  title: string
  statement?: string
  inputSpec?: string
  outputSpec?: string
  reason?: string
}

export type ProblemRevision = {
  action: string
  operationId: string
  testdataRevisionId?: string
  fileManifestId?: string
  id: string
  problemId: string
  revisionNo: number
  typeCode: string
  typeConfig: JudgeConfig
  timeLimitMs: number
  memoryLimitKb: number
  branches: LocalizedContent[]
  createdBy: string
  reason?: string
  createdAt: string
  publishedAt: string | null
  state: RevisionState
}

export type ProblemBase = {
  accessSummary?: {
    sitewide: boolean
    teams: string[]
    userCount: number
    hasDenials: boolean
  }
  publishedRevisionId?: string
  id: string
  bankId: string
  /** 归属域；零 UUID（`0`）为全局根域。 */
  /** 平台管理员设置的「全站公开」标志：跨越域墙对全站可见。 */
  slug: string
  ownerId: string
  currentRevisionId: string
  createdAt: string
  updatedAt: string
  deletedAt?: string | null
}

export type ProblemSummary = ProblemBase & {
  bank: ProblemBank
  currentRevision: ProblemRevision
  /** 标签字典中的标签名（designed；可变元数据，不进修订历史）。 */
  tags?: string[]
  difficulty?: ProblemDifficulty
  /**
   * 题目钉死的执行器列表（designed）：提交/IDE 只能用其中 language/version
   * 组合；列表摘要不含 template，模板只在详情接口返回。空列表禁止提交与运行。
   */
  languages?: ProblemLanguage[]
  /** 元数据（标签/难度/语言）最后操作主体与时间（不产生修订）。 */
  metaUpdatedBy?: string
  metaUpdatedAt?: string
  /** 评测统计（designed）；仅统计已判定的提交。 */
  stats?: ProblemStats
  /** 当前用户的通过状态（designed）；未登录或从未提交时缺省。 */
  myStatus?: ProblemMyStatus
}

export type ProblemStats = {
  submissionCount: number
  acceptedCount: number
}

export type ProblemTag = {
  id?: string
  name: string
  usageCount: number
}

export type ProblemGrant = {
  teamRoles?: string[]
  id: string
  problemId: string
  subjectKind: GrantSubjectKind
  subjectId?: string
  permission: ProblemGrantPermission
  effect: GrantEffect
  expiresAt: string | null
  createdBy: string
  createdAt: string
}

export type ProblemDetail = ProblemSummary & {
  submissionFiles?: string[]
  revisions: ProblemRevision[]
  grants: ProblemGrant[]
  permissions?: { edit: boolean; assignPermissions: boolean }
}

/** Current editable state; histories and grants have separate read endpoints. */
export type ProblemEditorSnapshot = Omit<
  ProblemDetail,
  'revisions' | 'grants'
> & { version?: number; sectionVersions?: SectionVersions }

export type ProblemHistorySection = 'statement' | 'config' | 'testdata' | 'acl'
export type SectionVersions = Partial<Record<ProblemHistorySection, number>>
export type SectionRevision = {
  id: string
  section: ProblemHistorySection
  version: number
  sourceRevisionId: string
  createdBy: string
  reason: string
  createdAt: string
  data: Record<string, unknown>
}
export type SectionRevisionPage = {
  items: SectionRevision[]
  total: number
  page: number
  pageSize: number
  section: ProblemHistorySection
}
export type RestoreSectionOptions = {
  paths?: string[]
  source?: 'before' | 'after'
  replace?: boolean
}

export type BatchProblemGrants = {
  expectedRevision: number
  teamRoles?: string[]
  subjects?: { kind: 'user' | 'team' | 'sitewide'; id?: string }[]
  permissions?: ('view' | 'edit')[]
  effect?: 'allow' | 'deny'
  expiresAt?: string | null
  revokeIds?: string[]
  reason: string
}

export type ProblemACL = {
  currentOwnerId?: string
  previousOwnerId?: string
  newOwnerId?: string
  revision: number
  items: ProblemGrant[]
  testdataDownloadsEnabled: boolean
}

export type ProblemCreateRequest = {
  grants?: ProblemGrantInput[]
  slug: string
  bankId?: string
  /** 归属域：根域（主题库默认）/ 团队域 / 个人域；缺省为根域。 */
  typeCode: string
  typeConfig?: JudgeConfig
  timeLimitMs?: number
  memoryLimitKb?: number
  tags?: string[]
  difficulty?: ProblemDifficulty
  languages?: ProblemLanguage[]
  reason?: string
} & { branches: LocalizedContent[] }

export type ProblemUpdateRequest = {
  typeCode?: string
  typeConfig?: JudgeConfig
  timeLimitMs?: number
  memoryLimitKb?: number
  branches?: LocalizedContent[]
  /** Move this named statement branch to the front of the draft revision. */
  defaultBranch?: string
  reason?: string
}

/**
 * 可变元数据（标签/难度）更新：不产生题目修订，tags 为全量替换；
 * 字典中不存在的标签名由后端即时创建（designed 契约）。
 */
export type ProblemMetaUpdateRequest = {
  tags?: string[]
  difficulty?: ProblemDifficulty
  /** 全量替换允许列表；空数组禁止提交与运行；缺省不变。 */
  languages?: ProblemLanguage[] | null
}

export type RevisionReason = {
  reason?: string
}

export type PrivilegedReason = {
  reason: string
}

export type ProblemPublishRequest = PrivilegedReason & {
  revisionId: string
}

export type TestAsset =
  { text: string; fileId?: never } | { fileId: string; text?: never }

export type TestCaseInput = {
  type: TestCaseType
  input?: TestAsset
  expectedOutput?: TestAsset
  config?: Record<string, unknown>
  reason?: string
}

export type TestCase = TestCaseInput & {
  id: string
  testdataRevisionId: string
  groupId: string
  ordinal: number
}

export type TestCaseGroupInput = {
  /** 子任务聚合方式（openapi scoringType，默认 sum）。 */
  scoringType?: 'sum' | 'group_min'
  name: string
  /** 依赖的子任务名列表（designed；空 = 无依赖）。循环依赖合法：
   * 依赖图缩点成 SCC，环内一点挂掉整环挂掉、下游级联挂掉。 */
  dependencyGroupNames?: string[]
  ordinal?: number
  /** 该 subtask 的总分：Sum 组平均分摊到每个测试点；Min 组整组取此分。 */
  score?: number
  /** 组级时空覆盖（缺省 = 继承题目级；时间/内存/分数全部以组为单位）。 */
  timeLimitMs?: number
  memoryLimitKb?: number
  checkerConfig?: Record<string, unknown>
  cases?: TestCaseInput[]
  reason?: string
}

export type TestCaseGroup = TestCaseGroupInput & {
  id: string
  testdataRevisionId: string
  dependencyGroupId?: string
  cases: TestCase[]
}

export type TestdataRevision = {
  id: string
  problemId: string
  problemRevisionId: string
  revisionNo: number
  sourceRevisionId?: string
  createdBy: string
  reason?: string
  createdAt: string
  publishedAt: string | null
  groups: TestCaseGroup[]
}

export type TestdataCreateRequest = {
  problemRevisionId?: string
  groups: TestCaseGroupInput[]
  reason?: string
}

export type TestdataPatchRequest = {
  groups: TestCaseGroupInput[]
  reason?: string
}

export type ProblemGrantInput = {
  teamRoles?: string[]
  subjectKind: GrantSubjectKind
  subjectId?: string
  permission: ProblemGrantPermission
  effect: GrantEffect
  reason: string
  expiresAt?: string | null
}

/** 题目钉死的执行器条目（openapi ProblemLanguage）。 */
export type ProblemLanguage = {
  language: 'cpp' | 'java' | 'pascal' | 'python' | 'go' | 'c'
  version: string
  /** 服务端钉死的编译选项（展示用只读徽标；提交/运行不传）。 */
  options?: string
  /** 模板骨架（仅详情接口返回；列表摘要不含）。 */
  template?: string
}

/** 语言全集条目（GET /languages，designed）：平台可执行的 language/version。 */
export type LanguageCatalogEntry = {
  language: ProblemLanguage['language']
  version: string
  displayName: string
}

/** LLM 翻译任务（openapi TranslationTask）。 */
export type TranslationTask = {
  id: string
  problemSlug: string
  sourceBranch?: string
  targetLocale: Locale
  actor: string
  status: 'pending' | 'running' | 'done' | 'failed'
  error?: string
  createdAt: string
  finishedAt?: string | null
  /** pending 时的排队位置（1 = 下一个执行）；其余状态为 0/缺省。 */
  queuePosition?: number
}

/** 翻译服务配置（openapi LLMConfig；GET 返回脱敏 apiKey）。 */
export type LLMConfig = {
  provider: string
  baseUrl: string
  model: string
  apiKey: string
}

/** 在线 IDE 单次样例运行结果（openapi IdeRunResult）。 */
export type IdeRunResult = {
  jobId: string
  runId: string
  verdict: string
  stdout: string
  stderr: string
  compileError?: string
}

/** 回收站条目（GET /admin/problems/trash，designed）：已删除（retracted）题目。 */
export type DeletedProblemSummary = {
  slug: string
  title?: string
  deletedAt?: string
  deletedBy?: string
  reason?: string
}

export type ProblemACLRevision = {
  id: string
  revision: number
  items?: ProblemGrant[]
  changedBy: string
  reason: string
  createdAt: string
}

export type NumericMetricSummary = {
  count: number
  min: number
  median: number
  p90: number
  max: number
  average: number
}

export type ProblemScoreBucket = {
  key: string
  label: string
  minPercent: number
  maxPercent: number
  submissionCount: number
  userBestCount: number
}

export type ProblemExactScore = {
  score: number
  submissionCount: number
  userBestCount: number
}

export type ProblemVerdictStat = {
  verdictCode: string
  count: number
}

export type ProblemLanguageStat = {
  language: string
  submissionCount: number
  acceptedCount: number
  averageScore: number
}

export type ProblemStatisticsSummary = {
  submissionCount: number
  acceptedCount: number
  acceptanceRate: number
  attemptedUsers: number
  solvedUsers: number
  userSolveRate: number
  averageScore: number
  medianScore: number
  maxPossibleScore: number
}

export type ProblemStatistics = {
  problemId: string
  problemSlug: string
  generatedAt: string
  summary: ProblemStatisticsSummary
  scoreBuckets: ProblemScoreBucket[]
  exactScores: ProblemExactScore[]
  verdicts: ProblemVerdictStat[]
  languages: ProblemLanguageStat[]
  acceptedRuntime: NumericMetricSummary
  acceptedMemory: NumericMetricSummary
}
