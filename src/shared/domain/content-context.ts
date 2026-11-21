import type { WorkspaceKind } from './types'

/** Defaults for blogs; individual workspaces are owner-filtered views. */
export function blogContext(kind: WorkspaceKind, personalWorkspace: boolean) {
  return {
    postVisibility: personalWorkspace
      ? ('private' as const)
      : kind === 'team'
        ? ('domain' as const)
        : ('public' as const),
    noticeKey: personalWorkspace
      ? 'domain.notice.individual'
      : kind === 'team'
        ? 'domain.notice.team'
        : 'domain.notice.global',
  }
}
