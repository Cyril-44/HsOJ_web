/** Query values must match the canonical problem slug syntax. */
export function parseProblemSlugQuery(value: unknown): string {
  return typeof value === 'string' && /^[a-z0-9][a-z0-9_-]{1,127}$/.test(value)
    ? value
    : ''
}
