import type { ContestFormat } from './types'

export const contestFormats: ContestFormat[] = [
  'fully_open',
  'csp',
  'noi',
  'acm',
  'cf',
]

export function contestDefaults(format: ContestFormat) {
  const competitive = format === 'acm' || format === 'cf'
  return {
    freezeMinutes: competitive ? 60 : 0,
    penaltyMinutes: competitive ? 20 : 0,
  }
}

export function virtualContestPath(contestId: string, virtualId: string) {
  return `/contests/${encodeURIComponent(contestId)}/virtual/${encodeURIComponent(virtualId)}`
}

export function contestProblemPath(
  contestId: string,
  label: string,
  submit = false,
  virtualId = '',
) {
  const prefix = virtualId
    ? virtualContestPath(contestId, virtualId)
    : `/contests/${encodeURIComponent(contestId)}`
  return `${prefix}/problems/${encodeURIComponent(label)}${submit ? '/submit' : ''}`
}

export function localDateTime(iso: string) {
  const date = new Date(iso)
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16)
}
