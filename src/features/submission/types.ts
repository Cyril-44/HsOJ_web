export type SubmissionStatus = 'queued' | 'running' | 'done' | 'failed'
export type CodePermission = 'open' | 'owner' | 'team' | 'admin' | 'denied'

/** 评测判定（openapi SubmissionVerdict）；旧 worker 的自由文本由前端归一化。 */
export type SubmissionVerdict =
  | 'accepted'
  | 'wrong_answer'
  | 'time_limit_exceeded'
  | 'memory_limit_exceeded'
  | 'output_limit_exceeded'
  | 'runtime_error'
  | 'compile_error'
  | 'system_error'
  | 'skipped'
  | 'pending'

/**
 * 持久化评测产物：input/answer 仅提供 testdata 文件引用，不含 preview。
 * 输出与日志可带截断 preview；完整 userdata 文件需通过鉴权 raw 请求下载。
 */
export type SubmissionArtifact = {
  preview?: string
  truncated: boolean
  bytes?: number
  fileId?: string
}

/** 按题型下发相关子集：traditional→input/output/answer/stderr/checker；interactive→feed/output/stderr/checker；output_only→answer/output/checker。 */
export type SubmissionArtifacts = {
  input?: SubmissionArtifact
  feed?: SubmissionArtifact
  output?: SubmissionArtifact
  answer?: SubmissionArtifact
  stderr?: SubmissionArtifact
  checkerOutput?: SubmissionArtifact
}

export type SubmissionCreateRequest = {
  problemSlug: string
  teamId?: string | null
  /** 执行器引用：旧语义裸 slug（python3/go/cpp17）或 "language/version"（cpp/17…）。 */
  language: string
  source: string
  partnerSource?: string
  openSource?: boolean | null
  reason?: string
}

export type SubmissionCaseResult = {
  caseId: string
  caseNo: number
  status: string
  verdict: string
  verdictCode?: SubmissionVerdict
  score: number
  /** 该测试点满分（来自关联测试数据权重）。 */
  maxScore?: number
  /** 子任务（测试点分组）名，用于分组与子任务得分聚合。 */
  groupName?: string
  groupOrdinal?: number
  timeMs: number
  wallTimeMs: number
  memoryKb: number
  exitCode: number
  signal?: number
  checkerMessage?: string
  sandbox?: string
  artifacts?: SubmissionArtifacts
}

export type SubmissionSubtaskResult = {
  name: string
  ordinal?: number
  score: number
  maxScore: number
  verdictCode?: SubmissionVerdict
}

export type SubmissionRevision = {
  id: string
  revisionNo: number
  trigger: 'submit' | 'rejudge' | 'appeal' | 'admin'
  jobId: string
  runId: string
  problemRevisionId: string
  testdataRevisionId: string
  sourceSha256: string
  isOpenSource: boolean
  requestedBy: string
  reason?: string
  status: SubmissionStatus
  verdict: string
  verdictCode?: SubmissionVerdict
  score: number
  /** 本次提交满分（题目测试数据权重决定）。 */
  maxScore?: number
  subtaskResults?: SubmissionSubtaskResult[]
  /** 编译输出（CE 日志，1KiB 截断 + 持久化文件）。 */
  compileOutput?: SubmissionArtifact
  totalTimeMs: number
  peakMemoryKb: number
  cases: SubmissionCaseResult[]
  createdAt: string
  finishedAt: string | null
}

export type Submission = {
  id: string
  userId: string
  teamId?: string | null
  problemId: string
  problemSlug: string
  language: string
  currentRevisionId: string
  createdAt: string
  updatedAt: string
}

export type SubmissionView = Submission & {
  source?: string
  sourceAvailable: boolean
  codePermission: CodePermission
  currentRevision: SubmissionRevision
  revisions: SubmissionRevision[]
}
