export type FileHistoryTab = 'before' | 'after' | 'logs'
export type FileHistorySnapshotSource = Exclude<FileHistoryTab, 'logs'>

export type FileHistoryItem = {
  id: string
  revision: number
  actionLabel: string
  reason?: string
  createdAt: string
  fileCount?: number
}

export type FileHistoryChange = {
  kind: 'add' | 'delete' | 'move' | 'replace'
  before?: { path: string }
  after?: { path: string }
}
