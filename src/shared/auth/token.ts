type Claims = { sub?: unknown; exp?: unknown }

export function tokenClaims(token: string | null): Claims | null {
  const payload = token?.split('.')[1]
  if (!payload) return null
  try {
    return JSON.parse(
      atob(payload.replace(/-/g, '+').replace(/_/g, '/')),
    ) as Claims
  } catch {
    return null
  }
}

export function tokenUsable(token: string | null): boolean {
  if (!token) return false
  const exp = tokenClaims(token)?.exp
  return typeof exp !== 'number' || Date.now() < exp * 1000 - 30_000
}

// Rotation changes the token, not its owner. Account changes and logout must
// still invalidate files and responses belonging to the previous account.
export function sameAuthSession(a: string | null, b: string | null): boolean {
  if (!a || !b) return false
  if (a === b) return true
  const subject = tokenClaims(a)?.sub
  return (
    typeof subject === 'string' &&
    subject !== '' &&
    subject === tokenClaims(b)?.sub
  )
}
