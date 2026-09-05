import type { UserRole } from '../shared/types'

export type RouteMeta = {
  title: string
  authRequired?: boolean
  workspaceRequired?: boolean
  teamPermission?: string
  teamRole?: UserRole
}
