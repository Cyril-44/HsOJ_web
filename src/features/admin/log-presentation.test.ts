import { describe, expect, it } from 'vitest'
import type { AuditEvent } from './types'
import {
  auditIpLine,
  auditLogGroup,
  auditLogTypeLabel,
  isAuditLogGroupId,
} from './log-presentation'

const translations = (key: string) =>
  ({
    'adminLogs.groups.account_security': 'Account security',
    'adminLogs.groups.drive_operations': 'Drive operations',
    'adminLogs.source.problem': 'Problem edits',
    'adminLogs.ipPrivate': 'Private network',
    'adminLogs.ipUnknown': 'Unknown location',
  })[key] ?? key

describe('audit log presentation', () => {
  it('groups account security, Drive operations, and literal Drive prefixes', () => {
    expect(auditLogGroup({ source: 'auth', action: 'login_failure' })).toBe(
      'account_security',
    )
    expect(auditLogGroup({ source: 'user', action: 'profile_update' })).toBe(
      'account_security',
    )
    expect(auditLogGroup({ source: 'user', action: 'drivexfoo' })).toBe(
      'account_security',
    )
    expect(auditLogGroup({ source: 'user', action: 'drive_read' })).toBe(
      'drive_operations',
    )
    expect(
      auditLogGroup({ source: 'problem', action: 'file_upload' }),
    ).toBeNull()
  })

  it('renders grouped type labels without losing other source labels', () => {
    expect(
      auditLogTypeLabel(
        { source: 'auth', action: 'access_token' },
        translations,
      ),
    ).toBe('Account security')
    expect(
      auditLogTypeLabel(
        { source: 'user', action: 'drive_write' },
        translations,
      ),
    ).toBe('Drive operations')
    expect(
      auditLogTypeLabel(
        { source: 'problem', action: 'file_write' },
        translations,
      ),
    ).toBe('Problem edits')
    expect(isAuditLogGroupId('drive_operations')).toBe(true)
    expect(isAuditLogGroupId('account')).toBe(false)
  })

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
