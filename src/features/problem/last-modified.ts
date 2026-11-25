import type { ProblemSummary } from './types'

export const NIL_UUID = '00000000-0000-0000-0000-000000000000'

export function isValidUserId(
  value: string | null | undefined,
): value is string {
  if (typeof value !== 'string') return false
  const trimmed = value.trim()
  return (
    Boolean(trimmed) &&
    trimmed.toLowerCase() !== 'null' &&
    trimmed !== NIL_UUID
  )
}

export function isValidTimestamp(
  value: string | null | undefined,
): value is string {
  if (typeof value !== 'string' || !value.trim()) return false
  const date = new Date(value)
  return !Number.isNaN(date.getTime()) && date.getUTCFullYear() > 1
}

export type ProblemLastModified = {
  userId: string
  at: string | null
}

/**
 * Resolves the last modified actor and timestamp for a problem.
 * Falls back from metadata editor to latest revision creator or problem owner
 * while ignoring nil UUIDs, literal "null", and Go zero timestamps.
 */
export function resolveProblemLastModified(
  problem:
    | Pick<
        ProblemSummary,
        | 'metaUpdatedBy'
        | 'metaUpdatedAt'
        | 'currentRevision'
        | 'ownerId'
        | 'updatedAt'
        | 'createdAt'
      >
    | null
    | undefined,
): ProblemLastModified | null {
  if (!problem) return null

  const metaActor = isValidUserId(problem.metaUpdatedBy)
    ? problem.metaUpdatedBy.trim()
    : null
  const metaAt = isValidTimestamp(problem.metaUpdatedAt)
    ? problem.metaUpdatedAt
    : null

  const revActor = isValidUserId(problem.currentRevision?.createdBy)
    ? problem.currentRevision.createdBy.trim()
    : null
  const revAt = isValidTimestamp(problem.currentRevision?.createdAt)
    ? problem.currentRevision.createdAt
    : null

  if (metaActor && revActor) {
    if (
      metaAt &&
      revAt &&
      new Date(revAt).getTime() > new Date(metaAt).getTime()
    ) {
      return { userId: revActor, at: revAt }
    }
    return { userId: metaActor, at: metaAt ?? revAt }
  }

  if (metaActor) return { userId: metaActor, at: metaAt }
  if (revActor) return { userId: revActor, at: revAt }

  if (isValidUserId(problem.ownerId)) {
    const fallbackAt = isValidTimestamp(problem.updatedAt)
      ? problem.updatedAt
      : isValidTimestamp(problem.createdAt)
        ? problem.createdAt
        : null
    return { userId: problem.ownerId.trim(), at: fallbackAt }
  }

  return null
}
