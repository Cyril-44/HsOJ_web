export function collectI18nUsage(): {
  used: Set<string>
  keepHints: Set<string>
  subtreePrefixes: Set<string>
}
export function flattenLocaleKeys(value: unknown, prefix?: string): Set<string>
export const srcRoot: string
