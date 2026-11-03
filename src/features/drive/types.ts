import type { FileManagerEntry } from '../file-manager/types'

/** Personal drive metadata and optimistic head revision. */
export type Drive = {
  id: string
  ownerId: string
  name: string
  createdAt: string
  revision: number
}

export type DriveEntry = FileManagerEntry

export type DriveOperationAction =
  'mkdir' | 'rename' | 'move' | 'copy' | 'delete' | 'extract'

export type DriveOperationRequest = {
  expectedRevision: number
  action: DriveOperationAction
  entryIds?: string[]
  destinationPath?: string
  name?: string
  reason?: string
  replace?: boolean
  operationId?: string
}

export type DriveHistoryOperation = {
  id: string
  revision: number
  action: string
  actorId: string
  actorName?: string
  reason: string
  createdAt: string
  changeCount: number
  fileCount: number
}

export type DriveHistoryChange = {
  kind: 'add' | 'delete' | 'replace' | 'move'
  before?: DriveEntry
  after?: DriveEntry
}

export type DriveHistoryDetail = {
  items: DriveEntry[]
  changes: DriveHistoryChange[]
  directory: string
  revision: number
  total: number
  page: number
  pageSize: number
}

export type DriveShare = {
  id: string
  url: string
  passwordRequired: boolean
  expiresAt?: string | null
  revoked: boolean
  createdAt: string
  entries: Array<{
    entryId: string
    path: string
    name: string
    kind: 'file' | 'directory'
    fileCount: number
  }>
}

export type DriveShareStatus = Pick<DriveShare, 'id' | 'revoked'>

export type PublicDriveShare = {
  id: string
  passwordRequired: boolean
  expiresAt?: string | null
  name?: string
  fileCount?: number
}
