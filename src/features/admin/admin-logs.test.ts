import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, reactive, ref, type Ref } from 'vue'
import type { AdminOperation, AuditEvent } from './types'

const api = vi.hoisted(() => ({
  events: vi.fn(),
  operations: vi.fn(),
  rollback: vi.fn(),
}))
vi.mock('./api', () => ({ adminLogApi: api }))
vi.mock('vue', async (original) => ({
  ...(await original<typeof import('vue')>()),
  onMounted: vi.fn(),
  useId: () => 'logs-test',
  useSSRContext: () => ({ modules: new Set() }),
}))
vi.mock('vue-i18n', async (original) => ({
  ...(await original<typeof import('vue-i18n')>()),
  useI18n: () => ({ t: (key: string) => key }),
}))
const auth = reactive({ user: { role: 'admin' } })
vi.mock('../auth/stores/auth', () => ({ useAuthStore: () => auth }))
vi.mock('../../shared/user-names/useUserNames', () => ({
  useUserNames: () => ({ resolve: (id: string) => id }),
}))
vi.mock('../../shared/notifications/notifications', () => ({
  useNotificationMessage: () => ref(''),
}))
vi.mock('./components/AdminTabs.vue', () => ({ default: {} }))
vi.mock('./components/AdminLogTable.vue', () => ({ default: {} }))
vi.mock('./components/OperationHistoryPanel.vue', () => ({ default: {} }))
vi.mock('../../shared/components/PaginationBar.vue', () => ({ default: {} }))
vi.mock('../../shared/components/ReasonAction.vue', () => ({ default: {} }))
import AdminLogsPage from '../../pages/AdminLogsPage.vue'

type Paged<T> = {
  load: (page?: number) => Promise<void>
  page: Ref<number>
  items: Ref<T[]>
  hasError: Ref<boolean>
}
type Page = Paged<AuditEvent> & {
  events: Ref<AuditEvent[]>
  selectTab: (tab: 'audit' | 'operations') => void
  activeTab: Ref<string>
  operationsVisited: Ref<boolean>
  operationsPanel: Ref<{ reload: () => void } | null>
  refresh: () => void
  toggleSource: (source: string, checked: boolean) => void
  enabledSources: Ref<Set<string>>
}
type History = Paged<AdminOperation> & {
  restore: (id: string, reason: string) => Promise<void>
}
const scopes: ReturnType<typeof effectScope>[] = []
afterEach(() => {
  scopes.splice(0).forEach((scope) => scope.stop())
})
function setup<T>(component: unknown) {
  const scope = effectScope()
  scopes.push(scope)
  return scope.run(() =>
    (component as { setup: (props: object, context: object) => T }).setup(
      {},
      { expose: vi.fn(), emit: vi.fn() },
    ),
  )!
}
const event = {
  id: 'event',
  actorId: 'author',
  source: 'problem',
  action: 'UpdateProblem',
  summary: 'Updated',
  occurredAt: '2026-10-25T00:00:00Z',
}
const operation = {
  id: 'original',
  actorId: 'author',
  action: 'UpdateProblem',
  reason: 'Edit statement',
  occurredAt: '2026-10-25T00:00:00Z',
  rows: 2,
}

beforeEach(() => {
  vi.clearAllMocks()
  auth.user.role = 'admin'
  api.events.mockResolvedValue({
    items: [event],
    total: 120,
    availableSources: ['problem', 'permissions'],
  })
  api.operations.mockResolvedValue({ items: [operation], total: 120 })
})

describe('log tabs and history', () => {
  it('keeps audit filters and pages while switching tabs and refreshes the selected view', async () => {
    const page = setup<Page>(AdminLogsPage)
    await page.load(2)
    page.toggleSource('permissions', true)
    await nextTick()
    await vi.waitFor(() => expect(page.page.value).toBe(1))
    expect(api.events.mock.calls.at(-1)?.[0]).toMatchObject({
      page: 1,
      sources: 'permissions',
    })
    await page.load(2)
    page.selectTab('operations')
    expect(page.operationsVisited.value).toBe(true)
    const reload = vi.fn()
    page.operationsPanel.value = { reload }
    page.refresh()
    expect(reload).toHaveBeenCalledOnce()
    page.selectTab('audit')
    expect(page.page.value).toBe(2)
    expect([...page.enabledSources.value]).toEqual(['permissions'])
    expect(page.events.value).toEqual([event])
    page.refresh()
    expect(api.events.mock.calls.at(-1)?.[0]).toMatchObject({
      page: 2,
      sources: 'permissions',
    })
  })

  it('does not request logs for a non-admin and loads after administrator identity arrives', async () => {
    auth.user.role = 'user'
    setup<Page>(AdminLogsPage)
    expect(api.events).not.toHaveBeenCalled()
    expect(api.operations).not.toHaveBeenCalled()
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
    page.toggleSource('permissions', true)
    await nextTick()
    await vi.waitFor(() => expect(page.page.value).toBe(1))
    release({
      items: [{ ...event, id: 'stale' }],
      total: 120,
      availableSources: ['problem', 'permissions'],
    })
    await slow
    expect(page.events.value).toEqual([event])
    expect(page.page.value).toBe(1)
  })

  it('refreshes history after rollback, retains original records and prevents duplicate writes', async () => {
    const { default: component } = await vi.importActual<{ default: unknown }>(
      './components/OperationHistoryPanel.vue',
    )
    const history = setup<History>(component)
    await history.load()
    let release!: () => void
    api.rollback.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        release = resolve
      }),
    )
    api.operations.mockResolvedValueOnce({
      items: [{ ...operation, id: 'rollback' }, operation],
      total: 121,
    })
    const restoring = history.restore('original', 'Restore previous state')
    await history.restore('original', 'Duplicate request')
    expect(api.rollback).toHaveBeenCalledOnce()
    expect(api.rollback).toHaveBeenCalledWith(
      'original',
      'Restore previous state',
    )
    release()
    await restoring
    expect(history.items.value.map((item) => item.id)).toEqual([
      'rollback',
      'original',
    ])
  })

  it('preserves history on rollback conflicts and recovers failed list requests', async () => {
    const { default: component } = await vi.importActual<{ default: unknown }>(
      './components/OperationHistoryPanel.vue',
    )
    const history = setup<History>(component)
    await history.load()
    api.rollback.mockRejectedValueOnce(new Error('history_conflict'))
    await history.restore('original', 'Restore previous state')
    expect(history.items.value).toEqual([operation])
    api.operations.mockRejectedValueOnce(new Error('offline'))
    await history.load()
    expect(history.hasError.value).toBe(true)
    await history.load()
    expect(history.hasError.value).toBe(false)
    expect(history.items.value).toEqual([operation])
  })
})
