import type { AuditEvent } from './types'

export const SUPPORTED_AUDIT_LOG_GROUPS = [
  'account_security',
  'drive_operations',
] as const

export type AuditLogGroupId = (typeof SUPPORTED_AUDIT_LOG_GROUPS)[number]

type Translator = (key: string) => string

export function isAuditLogGroupId(value: string): value is AuditLogGroupId {
  return SUPPORTED_AUDIT_LOG_GROUPS.includes(value as AuditLogGroupId)
}

export function auditLogGroup(
  event: { source: string; action: string },
): AuditLogGroupId | null {
  if (event.source === 'auth') return 'account_security'
  if (event.source !== 'user') return null
  return event.action.startsWith('drive_')
    ? 'drive_operations'
    : 'account_security'
}

export function auditLogTypeLabel(
  event: { source: string; action: string },
  t: Translator,
): string {
  const group = auditLogGroup(event)
  return group
    ? t(`adminLogs.groups.${group}`)
    : t(`adminLogs.source.${event.source}`)
}

function knownLocationPart(value: string | undefined): string | undefined {
  const trimmed = value?.trim()
  return trimmed && trimmed !== '0' ? trimmed : undefined
}

function localizedCountry(
  location: Extract<
    NonNullable<AuditEvent['ipLocation']>,
    { kind: 'location' }
  >,
  locale: string,
): string | undefined {
  const countryCode = knownLocationPart(location.countryCode)?.toUpperCase()
  if (countryCode) {
    try {
      const name = new Intl.DisplayNames([locale], { type: 'region' }).of(
        countryCode,
      )
      if (name && name !== countryCode) return name
    } catch {
      // An unexpected browser locale falls back to the server-provided country.
    }
  }
  return knownLocationPart(location.country)
}

function chinaParts(
  region: string | undefined,
  city: string | undefined,
): string[] {
  if (region && city) {
    const normalize = (value: string) =>
      value.replaceAll(/\s+/g, '').replace(/市$/, '')
    if (normalize(region) === normalize(city)) return [city]
  }
  return [region, city].filter((part): part is string => Boolean(part))
}

export function auditIpLine(
  event: { detail?: { ip?: string }; ipLocation?: AuditEvent['ipLocation'] },
  t: Translator,
  locale: string,
): string | null {
  const ip =
    typeof event.detail?.ip === 'string' ? event.detail.ip.trim() : undefined
  if (!ip) return null

  const location = event.ipLocation
  let locationText: string | undefined
  if (location?.kind === 'private') {
    locationText = t('adminLogs.ipPrivate')
  } else if (location?.kind === 'location') {
    const region = knownLocationPart(location.region)
    const city = knownLocationPart(location.city)
    const isp = knownLocationPart(location.isp)
    const countryCode = knownLocationPart(location.countryCode)?.toUpperCase()
    const country = localizedCountry(location, locale)
    const places =
      countryCode === 'CN'
        ? chinaParts(region, city)
        : [country, region, city].filter((part): part is string =>
            Boolean(part),
          )
    locationText = places.length ? places.join(' · ') : t('adminLogs.ipUnknown')
    if (isp) locationText += ` (${isp})`
  } else {
    locationText = t('adminLogs.ipUnknown')
  }
  return `${ip} · ${locationText}`
}
