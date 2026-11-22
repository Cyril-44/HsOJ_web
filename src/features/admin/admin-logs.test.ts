import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, reactive, ref, type Ref } from 'vue'
import type { AuditEvent, LogFilters } from './types'

const api = vi.hoisted(() => ({
  events: vi.fn(),
  settings: vi.fn(),
}))
const routerMocks = vi.hoisted(() => ({
  route: { path: '/admin/logs', query: {}, hash: '' },
  router: { push: vi.fn(), replace: vi.fn() },
}))
vi.mock('./api', () => ({
  adminLogApi: api,
  adminLogSettingsApi: { get: api.settings, update: vi.fn() },
}))
vi.mock('vue', async (original) => ({
  ...(await original<typeof import('vue')>()),
  useSSRContext: () => ({ modules: new Set() }),
}))
vi.mock('vue-i18n', async (original) => ({
  ...(await original<typeof import('vue-i18n')>()),
  useI18n: () => ({ t: (key: string) => key }),
}))
vi.mock('vue-router', () => ({
  useRoute: () => routerMocks.route,
  useRouter: () => routerMocks.router,
}))
const auth = reactive({ user: { role: 'admin' } })
vi.mock('../auth/stores/auth', () => ({ useAuthStore: () => auth }))
vi.mock('../../shared/user-names/useUserNames', () => ({
  useUserNames: () => ({ resolve: (id: string) => id }),
}))
vi.mock('../../shared/notifications/notifications', () => ({
  useNotificationMessage: () => ref(''),
}))
vi.mock('./components/AdminLogTable.vue', () => ({ default: {} }))
vi.mock('../../shared/components/PaginationBar.vue', () => ({ default: {} }))
import AdminLogsPage from '../../pages/AdminLogsPage.vue'
import AdminLogFilters from './components/AdminLogFilters.vue'

type Paged<T> = {
  load: (page?: number) => Promise<void>
  page: Ref<number>
  items: Ref<T[]>
  hasError: Ref<boolean>
}
type Page = Paged<AuditEvent> & {
  events: Ref<AuditEvent[]>
  filters: Ref<LogFilters>
}
type FilterControls = {
  from: Ref<string | null>
  to: Ref<string | null>
  actors: Ref<Array<{ id: string }>>
  statusCodes: Ref<string[]>
  reset: () => void
}
const scopes: ReturnType<typeof effectScope>[] = []
afterEach(() => {
  scopes.splice(0).forEach((scope) => scope.stop())
})
function setup<T>(
  component: unknown,
  props: object = {},
  context: object = { expose: vi.fn(), emit: vi.fn() },
) {
  const scope = effectScope()
  scopes.push(scope)
  return scope.run(() =>
    (component as { setup: (props: object, context: object) => T }).setup(
      props,
      context,
    ),
  )!
}
const event = {
  id: 'event',
  operationId: 'update_problem',
  type: 'PATCH /problems/{slug}',
  detail: { method: 'PATCH', path: '/problems/{slug}', outcome: 'success' },
  actorId: 'author',
  statusCode: 200,
  requestId: 'request-1',
  occurredAt: '2026-10-25T00:00:00Z',
}
beforeEach(() => {
  vi.clearAllMocks()
  auth.user.role = 'admin'
  api.events.mockResolvedValue({
    items: [event],
    total: 120,
    catalog: [],
  })
  api.settings.mockResolvedValue({ catalog: [], enabled: {}, revisionNo: 1 })
})

describe('request audit logs', () => {
  it('restarts paging on filter changes and refreshes the current filtered page', async () => {
    const page = setup<Page>(AdminLogsPage)
    await page.load(2)
    page.filters.value = { operationIds: 'update_problem' }
    await nextTick()
    await vi.waitFor(() => expect(page.page.value).toBe(1))
    expect(api.events.mock.calls.at(-1)?.[0]).toMatchObject({
      page: 1,
      operationIds: 'update_problem',
    })
    await page.load(2)
    expect(page.events.value).toEqual([event])
    await page.load()
    expect(api.events.mock.calls.at(-1)?.[0]).toMatchObject({
      page: 2,
      operationIds: 'update_problem',
    })
  })

  it('does not request logs for a non-admin and loads after administrator identity arrives', async () => {
    auth.user.role = 'user'
    setup<Page>(AdminLogsPage)
    expect(api.events).not.toHaveBeenCalled()
    auth.user.role = 'admin'
    await nextTick()
    expect(api.events).toHaveBeenCalledOnce()
  })

  it('retains the newest filtered results when older requests finish late', async () => {
    const page = setup<Page>(AdminLogsPage)
    await page.load()
    let release!: (value: object) => void
    api.events.mockReturnValueOnce(
      new Promise((resolve) => {
        release = resolve
      }),
    )
    const slow = page.load(2)
    page.filters.value = { operationIds: 'update_problem' }
    await nextTick()
    await vi.waitFor(() => expect(page.page.value).toBe(1))
    release({
      items: [{ ...event, id: 'stale' }],
      total: 120,
      catalog: [],
    })
    await slow
    expect(page.events.value).toEqual([event])
    expect(page.page.value).toBe(1)
  })

  it('recovers a failed request audit page with the selected filters', async () => {
    const page = setup<Page>(AdminLogsPage)
    await page.load()
    api.events.mockRejectedValueOnce(new Error('offline'))
    await page.load(2)
    expect(page.hasError.value).toBe(true)
    await page.load()
    expect(page.hasError.value).toBe(false)
    expect(page.events.value).toEqual([event])
    expect(api.events.mock.calls.at(-1)?.[0]).toMatchObject({ page: 2 })
  })

  it('preserves the operation filter when applying the date, actor, and status filters', async () => {
    const emit = vi.fn()
    const filters = setup<FilterControls>(
      AdminLogFilters,
      { modelValue: { operationIds: 'update_problem' } },
      { expose: vi.fn(), emit },
    )
    filters.from.value = '2026-10-25'
    filters.to.value = '2026-10-25'
    filters.actors.value = [{ id: 'author' }]
    filters.statusCodes.value = ['4XX', '400']
    await nextTick()
    expect(emit).toHaveBeenLastCalledWith('update:modelValue', {
      operationIds: 'update_problem',
      from: new Date(2026, 9, 25).toISOString(),
      to: new Date(2026, 9, 26).toISOString(),
      actorIds: 'author',
      statusCodes: '4xx,400',
    })
    const callsBeforeInvalid = emit.mock.calls.length
    filters.statusCodes.value = ['999']
    await nextTick()
    expect(emit.mock.calls.length).toBe(callsBeforeInvalid)
    filters.reset()
    expect(emit).toHaveBeenLastCalledWith('update:modelValue', {})
  })
})
