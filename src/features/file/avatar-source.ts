export const uploadedAvatarPattern =
  /^\/files\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/raw$/

export function uploadedAvatarId(source: string) {
  return uploadedAvatarPattern.exec(source)?.[1] ?? null
}

export function isHttpImageUrl(source: string) {
  try {
    const url = new URL(source)
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

export function isAvatarSourceValid(source: string) {
  return !source || Boolean(uploadedAvatarId(source)) || isHttpImageUrl(source)
}
