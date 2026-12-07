export type SubmissionStatus = 'queued' | 'running' | 'done' | 'failed'
export type CodePermission = 'open' | 'owner' | 'admin' | 'denied'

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
  | 'uke'
  | 'skipped'
  | 'pending'

/**
 * 常规评测响应中 input/answer 仅提供文件引用；展开时由独立接口按题目权限读取 1 KiB 预览。
 * 输出与日志提供已记录部分的 preview 和鉴权下载；captureTruncated 表示记录未覆盖全部字节。
 */
export type SubmissionArtifact = {
  preview?: string
  truncated: boolean
  captureTruncated?: boolean
  bytes?: number
  fileId?: string
}

export type SubmissionCasePreview = {
  artifacts: Partial<
    Record<
      keyof SubmissionArtifacts,
      {
        status: 'ready' | 'forbidden' | 'unavailable'
        /** Server-authorized full download for this artifact and pinned revision. */
        downloadable?: boolean
        preview?: string
        bytes: number
        truncated: boolean
      }
    >
  >
}

/** 按题型下发相关子集：traditional→input/output/answer/stderr/checker；interactive→feed/output/stderr/checker；output_only→answer/output/checker。 */
export type SubmissionArtifacts = {
  stageAOutput?: SubmissionArtifact
  input?: SubmissionArtifact
  feed?: SubmissionArtifact
  output?: SubmissionArtifact
  answer?: SubmissionArtifact
  stderr?: SubmissionArtifact
  checkerOutput?: SubmissionArtifact
}

export type SubmissionCreateRequest = {
  isPublic?: boolean
  problemSlug: string
  teamId?: string | null
  /** 题目允许列表中的执行器引用，如 "cpp/17"、"python/3" 或 "go"。 */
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
  stageATimeMs?: number
  stageBTimeMs?: number
  wallTimeMs: number
  memoryKb: number
  exitCode: number
  signal?: number
  message?: string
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

export type SubmissionProgress = {
  phase: 'compiling' | 'judging' | 'finished'
  completed: number
  total: number
  version: string
}

export type SubmissionRevision = {
  resultVisibility?: 'full' | 'compile_only' | 'aggregate'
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
  compilationStatus?: 'pending' | 'compiling' | 'succeeded' | 'failed'
  compilationFinishedAt?: string
  status: SubmissionStatus
  verdict: string
  verdictCode?: SubmissionVerdict
  /** Sealed contest results deliberately omit the score. */
  score?: number
  /** 本次提交满分（题目测试数据权重决定）。 */
  maxScore?: number
  subtaskResults?: SubmissionSubtaskResult[]
  progress?: SubmissionProgress
  /** 直接返回的评测错误说明，与 checker 输出分开。 */
  message?: string
  /** 编译输出（CE 日志，1KiB 截断 + 持久化文件）。 */
  compileOutput?: SubmissionArtifact
  totalTimeMs: number
  /** 单个测试点的最大 CPU 耗时；零值可省略。 */
  maxTimeMs?: number
  peakMemoryKb: number
  cases: SubmissionCaseResult[]
  createdAt: string
  finishedAt: string | null
}

export type Submission = {
  /** Present on privately exposed child submissions from a platform admin batch. */
  batchId?: string
  /** Contestant name for child submissions from a contest batch test. */
  batchContestant?: string
  sharing?: SubmissionSharing
  temporary?: boolean
  contestId?: string
  id: string
  userId: string
  teamId?: string | null
  problemId: string
  problemSlug: string
  problemTitle?: string
  language: string
  codeBytes?: number
  currentRevisionId: string
  createdAt: string
  updatedAt: string
}

export type SubmissionView = Submission & {
  canEditSharing?: boolean
  resultVisibility?: 'full' | 'compile_only' | 'aggregate'
  caseFilesAvailable?: boolean
  canRejudge?: boolean
  answers?: {
    name: string
    fileId: string
    bytes: number
    preview: string
    truncated: boolean
  }[]
  source?: string
  sourceAvailable: boolean
  codePermission: CodePermission
  currentRevision: SubmissionRevision
  revisions: SubmissionRevision[]
}

export type SubmissionSharing = {
  id: string
  version: number
  isPublic: boolean
  isOpenSource: boolean
  changedBy: string
  createdAt: string
  reason?: string
  restoredFrom?: string
}
