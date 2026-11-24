import { describe, expect, it } from 'vitest'
import {
  ADMIN_CAPABILITIES,
  firstAdminRoute,
  hasAdminCapability,
} from './capabilities'

const moderator = {
  id: 'm',
  email: '',
  displayName: '',
  preferredLocale: 'en-US' as const,
  role: 'moderator' as const,
  defaultCodeOpen: false,
  isActive: true,
  adminPermissions: [ADMIN_CAPABILITIES.users, ADMIN_CAPABILITIES.logs],
}

describe('admin capabilities', () => {
  it('grants only listed moderator capabilities and chooses the first reachable tab', () => {
    expect(hasAdminCapability(moderator, ADMIN_CAPABILITIES.logs)).toBe(true)
    expect(hasAdminCapability(moderator, ADMIN_CAPABILITIES.trash)).toBe(false)
    expect(firstAdminRoute(moderator)).toBe('/admin/logs')
  })

  it('keeps admin access complete while inactive accounts have no access', () => {
    const admin = { ...moderator, role: 'admin' as const }
    expect(hasAdminCapability(admin, ADMIN_CAPABILITIES.problemBanks)).toBe(
      true,
    )
    expect(
      hasAdminCapability(
        { ...admin, isActive: false },
        ADMIN_CAPABILITIES.logs,
      ),
    ).toBe(false)
    expect(firstAdminRoute({ ...admin, isActive: false })).toBeNull()
    expect(firstAdminRoute({ ...moderator, adminPermissions: [] })).toBeNull()
  })
})
