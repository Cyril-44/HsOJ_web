import type { JudgeConfig } from './judge-config'
import type { Locale } from '../../shared/i18n/types'

export type ProblemVisibility = 'public' | 'unlisted' | 'private' | 'archived'
export type RevisionState = 'draft' | 'active' | 'retracted'
export type ProblemBankKind = 'local' | 'remote'
export type TestCaseType =
  'traditional' | 'interactive' | 'communication' | 'output_only'
export type GrantSubjectKind =
  'user' | 'team' | 'workspace_role' | 'system_role'
export type ProblemGrantPermission = 'view' | 'edit' | 'manage'
export type GrantEffect = 'allow' | 'deny'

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

export type LocalizedContent = {
  statementMode?: StatementMode
  samples?: StatementSample[]
  constraints?: string
  pdfFileId?: string
  sections?: StatementSection[]
  locale: Locale
  title: string
  statement?: string
  inputSpec?: string
  outputSpec?: string
  reason?: string
}

export type ProblemRevision = {
  id: string
  problemId: string
  revisionNo: number
  visibility: ProblemVisibility
  typeCode: string
  typeConfig: JudgeConfig
  timeLimitMs: number
  memoryLimitKb: number
  locales: LocalizedContent[]
  createdBy: string
  reason?: string
  createdAt: string
  publishedAt: string | null
  state: RevisionState
}

export type ProblemBase = {
  id: string
  bankId: string
  /** 归属域；零 UUID（`0`）为全局根域。 */
  domainId?: string
  /** 平台管理员设置的「全站公开」标志：跨越域墙对全站可见。 */
  isGloballyExposed?: boolean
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
  /** Optional extension field; the current bootstrap API contract has no tags. */
  tags?: string[]
}

export type ProblemGrant = {
  id: string
  problemId: string
  subjectKind: GrantSubjectKind
  subjectId: string
  permission: ProblemGrantPermission
  effect: GrantEffect
  expiresAt: string | null
  createdBy: string
  createdAt: string
}

export type ProblemDetail = ProblemSummary & {
  revisions: ProblemRevision[]
  grants: ProblemGrant[]
}

export type ProblemCreateRequest = {
  slug: string
  bankId?: string
  /** 归属域：根域（主题库默认）/ 团队域 / 个人域；缺省为根域。 */
  domainId?: string
  typeCode: string
  typeConfig?: JudgeConfig
  visibility?: ProblemVisibility
  timeLimitMs?: number
  memoryLimitKb?: number
  reason?: string
} & (
  | { locales: LocalizedContent[]; locale?: never; title?: never }
  | (LocalizedContent & { locales?: never })
)

export type ProblemUpdateRequest = {
  visibility?: ProblemVisibility
  typeCode?: string
  typeConfig?: JudgeConfig
  timeLimitMs?: number
  memoryLimitKb?: number
  locales?: LocalizedContent[]
  reason?: string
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
  weight?: number
  config?: Record<string, unknown>
  reason?: string
}

export type TestCase = TestCaseInput & {
  id: string
  testdataRevisionId: string
  groupId: string
  ordinal: number
  weight: number
}

export type TestCaseGroupInput = {
  /** 子任务聚合方式（openapi scoringType，默认 sum）。 */
  scoringType?: 'sum' | 'group_min'
  name: string
  ordinal?: number
  scoreWeight?: number
  dependencyGroupName?: string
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
  subjectKind: GrantSubjectKind
  subjectId: string
  permission: ProblemGrantPermission
  effect: GrantEffect
  reason: string
  expiresAt?: string | null
}
