import type { SubmissionStatus } from '../../shared/types'
export type Submission = { id: string; problemId: string; status: SubmissionStatus; score: number }
