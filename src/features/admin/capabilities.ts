import type { User } from '../auth/types'

export const ADMIN_CAPABILITIES = {
  logs: 'admin.logs.view',
  submissions: 'admin.submissions.view',
  trash: 'admin.trash.manage',
  users: 'admin.users.manage',
  recaptcha: 'admin.recaptcha.manage',
  translate: 'admin.translate.manage',
  problemBanks: 'admin.problem_banks.manage',
} as const

export type AdminCapability =
  (typeof ADMIN_CAPABILITIES)[keyof typeof ADMIN_CAPABILITIES]

export function adminCapabilityForRoute(
  path: string,
  declared?: unknown,
): AdminCapability | undefined {
  if (
    typeof declared === 'string' &&
    Object.values(ADMIN_CAPABILITIES).includes(declared as AdminCapability)
  ) {
    return declared as AdminCapability
  }
  return ADMIN_CAPABILITY_ROUTES[path]
}

export const ADMIN_CAPABILITY_ROUTES: Partial<Record<string, AdminCapability>> =
  {
    '/admin/logs': ADMIN_CAPABILITIES.logs,
    '/admin/submissions': ADMIN_CAPABILITIES.submissions,
    '/admin/problems/trash': ADMIN_CAPABILITIES.trash,
    '/admin/users': ADMIN_CAPABILITIES.users,
    '/admin/recaptcha': ADMIN_CAPABILITIES.recaptcha,
    '/admin/translate': ADMIN_CAPABILITIES.translate,
    '/admin/problem-banks': ADMIN_CAPABILITIES.problemBanks,
  }

export const ADMIN_CAPABILITY_ITEMS = [
  { code: ADMIN_CAPABILITIES.logs, label: 'adminCapabilities.logs' },
  {
    code: ADMIN_CAPABILITIES.submissions,
    label: 'adminCapabilities.submissions',
  },
  { code: ADMIN_CAPABILITIES.trash, label: 'adminCapabilities.trash' },
  { code: ADMIN_CAPABILITIES.users, label: 'adminCapabilities.users' },
  { code: ADMIN_CAPABILITIES.recaptcha, label: 'adminCapabilities.recaptcha' },
  { code: ADMIN_CAPABILITIES.translate, label: 'adminCapabilities.translate' },
  {
    code: ADMIN_CAPABILITIES.problemBanks,
    label: 'adminCapabilities.problemBanks',
  },
] as const

export function hasAdminCapability(
  user: User | null | undefined,
  capability: AdminCapability,
): boolean {
  if (!user || user.isActive === false) return false
  return (
    user.role === 'admin' ||
    (user.role === 'moderator' &&
      user.adminPermissions?.includes(capability) === true)
  )
}

export function firstAdminRoute(user: User | null | undefined): string | null {
  if (!user || user.isActive === false) return null
  if (user.role === 'admin') return '/admin'
  return (
    Object.entries(ADMIN_CAPABILITY_ROUTES).find(
      ([path, capability]) =>
        capability && hasAdminCapability(user, capability),
    )?.[0] ?? null
  )
}
