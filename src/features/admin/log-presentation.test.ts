import { describe, expect, it } from 'vitest'
import type { AuditEvent } from './types'
import {
  auditIpLine,
  auditStatusTone,
  splitAuditType,
} from './log-presentation'

const translations = (key: string) =>
  ({
    'adminLogs.ipPrivate': 'Private network',
    'adminLogs.ipUnknown': 'Unknown location',
  })[key] ?? key

describe('audit log presentation', () => {
  it('formats compact location metadata and omits absent IP lines', () => {
    const event = (
      detail?: AuditEvent['detail'],
      ipLocation?: AuditEvent['ipLocation'],
    ) => ({
      detail,
      ipLocation,
    })

    expect(auditIpLine(event(), translations, 'en-US')).toBeNull()
    expect(
      auditIpLine(
        event({ ip: '192.168.1.5' }, { kind: 'private' }),
        translations,
        'en-US',
      ),
    ).toBe('192.168.1.5 · Private network')
    expect(
      auditIpLine(event({ ip: '203.0.113.8' }), translations, 'en-US'),
    ).toBe('203.0.113.8 · Unknown location')
    expect(
      auditIpLine(
        event(
          { ip: '203.0.113.9' },
          {
            kind: 'location',
            countryCode: 'CN',
            region: '北京市',
            city: '北京市',
            isp: 'Fixture ISP',
          },
        ),
        translations,
        'zh-CN',
      ),
    ).toBe('203.0.113.9 · 北京市 (Fixture ISP)')
    expect(
      auditIpLine(
        event(
          { ip: '8.8.8.8' },
          {
            kind: 'location',
            country: '0',
            countryCode: 'US',
            region: 'California',
            city: 'Mountain View',
            isp: 'Fixture Google',
          },
        ),
        translations,
        'en-US',
      ),
    ).toBe(
      '8.8.8.8 · United States · California · Mountain View (Fixture Google)',
    )
    expect(
      auditIpLine(
        event(
          { ip: '198.51.100.4' },
          {
            kind: 'location',
            country: 'Fixture Country',
            countryCode: '0',
            region: '',
            city: '0',
          },
        ),
        translations,
        'en-US',
      ),
    ).toBe('198.51.100.4 · Fixture Country')
  })

  it('splits canonical HTTP method and path from event type', () => {
    expect(splitAuditType({ type: 'POST /auth/login' })).toEqual({
      method: 'POST',
      path: '/auth/login',
    })
    expect(splitAuditType({ type: 'DELETE /blogs/{slug}' })).toEqual({
      method: 'DELETE',
      path: '/blogs/{slug}',
    })
    expect(
      splitAuditType({
        type: 'custom',
        detail: { method: 'get', path: '/healthz' },
      }),
    ).toEqual({ method: 'GET', path: '/healthz' })
    expect(splitAuditType({ type: 'plain-text' })).toBeNull()
  })

  it('classifies HTTP status codes and outcomes into semantic tones', () => {
    expect(auditStatusTone({ statusCode: 101 })).toBe('info')
    expect(auditStatusTone({ statusCode: 200 })).toBe('success')
    expect(auditStatusTone({ statusCode: 201 })).toBe('success')
    expect(auditStatusTone({ statusCode: 304 })).toBe('redirect')
    expect(auditStatusTone({ statusCode: 400 })).toBe('client-error')
    expect(auditStatusTone({ statusCode: 403 })).toBe('client-error')
    expect(auditStatusTone({ statusCode: 429 })).toBe('client-error')
    expect(auditStatusTone({ statusCode: 500 })).toBe('server-error')
    expect(auditStatusTone({ detail: { outcome: 'client_error' } })).toBe(
      'client-error',
    )
    expect(auditStatusTone({ detail: { outcome: 'server_error' } })).toBe(
      'server-error',
    )
    expect(auditStatusTone({ detail: { outcome: 'success' } })).toBe('success')
    expect(auditStatusTone({})).toBe('neutral')
  })
})
