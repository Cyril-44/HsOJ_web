import { SOURCE_LIMIT } from '../problem/judge-config'

const DRAFT_PREFIX = 'oj.submission-draft-v1:'
const MAX_DRAFT_ENTRIES = 50
const MAX_STORED_BYTES = SOURCE_LIMIT * 2 + 4096

export type SubmissionCodeDraft = {
  languageRef: string
  source: string
  partnerSource?: string
  updatedAt: number
}

function byteLength(value: string): number {
  return new TextEncoder().encode(value).length
}

export function submissionDraftKey(
  userId: string | undefined,
  problemSlug: string,
): string {
  const scope = userId?.trim() || 'anonymous'
  return `${DRAFT_PREFIX}${scope}:${problemSlug.trim()}`
}

export function loadSubmissionDraft(
  userId: string | undefined,
  problemSlug: string,
): SubmissionCodeDraft | null {
  if (typeof localStorage === 'undefined' || !problemSlug.trim()) return null
  try {
    const raw = localStorage.getItem(submissionDraftKey(userId, problemSlug))
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<SubmissionCodeDraft> | null
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      typeof parsed.languageRef !== 'string' ||
      !parsed.languageRef.trim() ||
      typeof parsed.source !== 'string' ||
      (parsed.partnerSource !== undefined &&
        typeof parsed.partnerSource !== 'string')
    )
      return null
    return {
      languageRef: parsed.languageRef,
      source: parsed.source,
      ...(parsed.partnerSource !== undefined
        ? { partnerSource: parsed.partnerSource }
        : {}),
      updatedAt:
        typeof parsed.updatedAt === 'number' && Number.isFinite(parsed.updatedAt)
          ? parsed.updatedAt
          : 0,
    }
  } catch {
    return null
  }
}

function listDraftEntries(): Array<{ key: string; updatedAt: number }> {
  const entries: Array<{ key: string; updatedAt: number }> = []
  for (let index = 0; index < localStorage.length; index += 1) {
    const key = localStorage.key(index)
    if (!key || !key.startsWith(DRAFT_PREFIX)) continue
    let updatedAt = 0
    try {
      const parsed = JSON.parse(localStorage.getItem(key) ?? 'null') as {
        updatedAt?: unknown
      } | null
      if (typeof parsed?.updatedAt === 'number') updatedAt = parsed.updatedAt
    } catch {
      updatedAt = 0
    }
    entries.push({ key, updatedAt })
  }
  entries.sort((left, right) => left.updatedAt - right.updatedAt)
  return entries
}

function pruneDrafts(excludeKey: string, maxKeep: number) {
  const entries = listDraftEntries().filter((entry) => entry.key !== excludeKey)
  while (entries.length > maxKeep) {
    const oldest = entries.shift()
    if (!oldest) break
    try {
      localStorage.removeItem(oldest.key)
    } catch {
      break
    }
  }
}

export function saveSubmissionDraft(
  userId: string | undefined,
  problemSlug: string,
  draft: Omit<SubmissionCodeDraft, 'updatedAt'>,
): boolean {
  if (
    typeof localStorage === 'undefined' ||
    !problemSlug.trim() ||
    !draft.languageRef.trim()
  )
    return false

  const payload: SubmissionCodeDraft = {
    languageRef: draft.languageRef,
    source: draft.source,
    ...(draft.partnerSource !== undefined
      ? { partnerSource: draft.partnerSource }
      : {}),
    updatedAt: Date.now(),
  }

  let serialized: string
  try {
    serialized = JSON.stringify(payload)
  } catch {
    return false
  }
  if (byteLength(serialized) > MAX_STORED_BYTES) return false

  const key = submissionDraftKey(userId, problemSlug)
  try {
    pruneDrafts(key, MAX_DRAFT_ENTRIES - 1)
    localStorage.setItem(key, serialized)
    return true
  } catch {
    const entries = listDraftEntries().filter((entry) => entry.key !== key)
    for (const entry of entries) {
      try {
        localStorage.removeItem(entry.key)
        localStorage.setItem(key, serialized)
        return true
      } catch {
        // Continue evicting older drafts until storage fits or none remain.
      }
    }
    return false
  }
}

export function clearSubmissionDraft(
  userId: string | undefined,
  problemSlug: string,
): void {
  if (typeof localStorage === 'undefined' || !problemSlug.trim()) return
  try {
    localStorage.removeItem(submissionDraftKey(userId, problemSlug))
  } catch {
    // Ignore storage access errors in restricted environments.
  }
}
