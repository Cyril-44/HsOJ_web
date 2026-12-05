export type AttachmentScope =
  | { slug: string; editor?: true }
  | { contestId: string; problemLabel: string; virtualId?: string }

function safeSegment(value: string) {
  if (!value || value === '.' || value === '..' || /[\\/\u0000-\u001f\u007f]/.test(value))
    throw new Error('Invalid attachment scope')
  return encodeURIComponent(value)
}

export function attachmentCollectionPath(scope: AttachmentScope) {
  if ('slug' in scope)
    return `/problems/${safeSegment(scope.slug)}/attachments`
  const suffix = scope.virtualId
    ? `?virtualId=${safeSegment(scope.virtualId)}`
    : ''
  return `/contests/${safeSegment(scope.contestId)}/problems/${safeSegment(scope.problemLabel)}/attachments${suffix}`
}

export function attachmentPath(id: string, scope: AttachmentScope) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))
    throw new Error('Invalid attachment id')
  if ('slug' in scope && scope.editor)
    return `/problems/${safeSegment(scope.slug)}/editor/attachments/${id}`
  if ('contestId' in scope) {
    const suffix = scope.virtualId
      ? `?virtualId=${safeSegment(scope.virtualId)}`
      : ''
    return `/contests/${safeSegment(scope.contestId)}/problems/${safeSegment(scope.problemLabel)}/attachments/${id}${suffix}`
  }
  return `${attachmentCollectionPath(scope)}/${id}`
}
