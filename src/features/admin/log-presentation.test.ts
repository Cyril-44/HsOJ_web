import { describe, expect, it } from 'vitest'
import type { AuditEvent } from './types'
import { auditIpLine } from './log-presentation'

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
})
