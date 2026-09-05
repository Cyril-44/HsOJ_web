export type UserRole = 'owner' | 'admin' | 'editor' | 'member' | 'viewer'
export type Workspace = { type: 'personal'; id: string } | { type: 'team'; id: string; slug: string }
export type SubmissionStatus = 'queued' | 'compiling' | 'running' | 'accepted' | 'wrong_answer' | 'runtime_error'
export type Permission = 'team.read' | 'team.manage' | 'problem.edit' | 'contest.manage' | 'drive.write'
