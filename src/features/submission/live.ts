import type { SubmissionRevision, SubmissionView } from './types'

function position(version?: string): bigint[] | undefined {
  if (!version || !/^\d+-\d+$/.test(version)) return
  return version.split('-').map((part) => BigInt(part))
}

/** Reconnect snapshots and SSE may overlap. Finished/newer runs win. */
export function latestRevision(
  current: SubmissionRevision,
  next: SubmissionRevision,
): SubmissionRevision {
  if (current.resultVisibility !== next.resultVisibility) return next
  if (next.revisionNo !== current.revisionNo)
    return next.revisionNo > current.revisionNo ? next : current
  const finished = (item: SubmissionRevision) =>
    item.status === 'done' || item.status === 'failed'
  if (finished(current) && !finished(next)) return current
  if (finished(next)) return next
  const before = position(current.progress?.version)
  const after = position(next.progress?.version)
  if (
    before &&
    (!after ||
      before[0]! > after[0]! ||
      (before[0] === after[0] && before[1]! > after[1]!))
  )
    return current
  return next
}

export function mergeSubmission(
  current: SubmissionView | null,
  next: SubmissionView,
): SubmissionView {
  if (!current || current.id !== next.id) return next
  if (current.resultVisibility !== next.resultVisibility) return next
  const revisions = new Map(current.revisions.map((item) => [item.id, item]))
  for (const item of [...next.revisions, next.currentRevision]) {
    const previous = revisions.get(item.id)
    revisions.set(item.id, previous ? latestRevision(previous, item) : item)
  }
  const revision = latestRevision(current.currentRevision, next.currentRevision)
  return {
    ...next,
    batchContestant: next.batchContestant || current.batchContestant,
    sharing:
      (current.sharing?.version ?? 0) > (next.sharing?.version ?? 0)
        ? current.sharing
        : next.sharing,
    currentRevisionId: revision.id,
    currentRevision: revision,
    revisions: [...revisions.values()].sort(
      (a, b) => a.revisionNo - b.revisionNo,
    ),
  }
}

/** Incremental UTF-8 SSE decoding, including CRLF and split multibyte text. */
export class SubmissionEventDecoder {
  private decoder = new TextDecoder()
  private buffer = ''
  private fragments: string[] = []

  push(chunk: Uint8Array): string[] {
    this.buffer += this.decoder.decode(chunk, { stream: true })
    const frames = this.buffer.split(/\r?\n\r?\n/)
    this.buffer = frames.pop() ?? ''
    if (frames.length) {
      frames[0] = this.fragments.join('') + frames[0]
      this.fragments = []
    }
    // Keep only the possible delimiter suffix in the scan buffer. Large
    // snapshots are assembled once, instead of rescanned on every chunk.
    if (this.buffer.length > 3) {
      this.fragments.push(this.buffer.slice(0, -3))
      this.buffer = this.buffer.slice(-3)
    }
    return frames.flatMap((frame) => {
      const lines = frame
        .split(/\r?\n/)
        .filter((line) => line.startsWith('data:'))
      return lines.length
        ? [lines.map((line) => line.slice(5).replace(/^ /, '')).join('\n')]
        : []
    })
  }
}
