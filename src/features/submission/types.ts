export type SubmissionStatus = 'queued' | 'running' | 'done' | 'failed'
export type CodePermission = 'open' | 'owner' | 'team' | 'admin' | 'denied'

export type SubmissionCreateRequest = {
  problemSlug: string
  teamId?: string | null
  language: 'python3' | 'go' | 'cpp17'
  source: string
  openSource?: boolean | null
  reason?: string
}

export type SubmissionCaseResult = {
  caseId: string
  caseNo: number
  status: string
  verdict: string
  score: number
  timeMs: number
  wallTimeMs: number
  memoryKb: number
  exitCode: number
  checkerMessage?: string
  sandbox?: string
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
  score: number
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
