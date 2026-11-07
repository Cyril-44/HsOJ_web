import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, reactive, ref, type Ref } from 'vue'
import type { AdminOperation, AuditEvent, LogFilters } from './types'

const api = vi.hoisted(() => ({
  events: vi.fn(),
  operations: vi.fn(),
  rollback: vi.fn(),
}))
const routerMocks = vi.hoisted(() => ({
  route: { path: '/admin/logs', query: {}, hash: '' },
  router: { push: vi.fn(), replace: vi.fn() },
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
vi.mock('./components/AdminTabs.vue', () => ({ default: {} }))
vi.mock('./components/AdminLogTable.vue', () => ({ default: {} }))
vi.mock('./components/OperationHistoryPanel.vue', () => ({ default: {} }))
vi.mock('../../shared/components/PaginationBar.vue', () => ({ default: {} }))
vi.mock('../../shared/components/ReasonAction.vue', () => ({ default: {} }))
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
  selectTab: (tab: 'audit' | 'operations') => void
  activeTab: Ref<string>
  operationsVisited: Ref<boolean>
  operationsPanel: Ref<{ reload: () => void } | null>
  refresh: () => void
  filters: Ref<LogFilters>
}
type History = Paged<AdminOperation> & {
  restore: (id: string, reason: string) => Promise<void>
}
type FilterOption = {
  kind: 'group' | 'source' | 'action'
  value: string
  label: string
}
type FilterControls = {
  updateSelection: (option: FilterOption, checked: boolean) => void
  isSelected: (option: FilterOption) => boolean
  search: Ref<string>
  filteredCategories: Ref<
    Array<{
      kind: 'group' | 'source'
      value: string
      label: string
      children: Array<{
        kind: 'action'
        value: string
        label: string
        source: string
        action: string
      }>
    }>
  >
  actionOptions: Ref<
    Array<{ kind: 'action'; value: string; label: string; detail: string }>
  >
  categories: Ref<
    Array<{
      kind: 'group' | 'source'
      value: string
      label: string
      children: Array<{
        kind: 'action'
        value: string
        label: string
        source: string
        action: string
      }>
    }>
  >
  isIndeterminate: (
    category: FilterControls['categories']['value'][number],
  ) => boolean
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
  restorable: true,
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
    page.filters.value = { sources: 'permissions' }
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
    expect(page.filters.value.sources).toBe('permissions')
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
    page.filters.value = { sources: 'permissions' }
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

  it('enables audit groups while operation filters remain raw only', () => {
    const auditEmit = vi.fn()
    const auditFilters = setup<FilterControls>(
      AdminLogFilters,
      {
        modelValue: { sources: 'problem' },
        mode: 'audit',
        sources: ['problem'],
        actions: [{ source: 'user', action: 'drive_read' }],
        groups: ['account_security', 'drive_operations'],
      },
      { expose: vi.fn(), emit: auditEmit },
    )
    auditFilters.updateSelection(
      { kind: 'group', value: 'account_security', label: 'Account security' },
      true,
    )
    expect(auditEmit).toHaveBeenLastCalledWith('update:modelValue', {
      sources: 'problem',
      actions: undefined,
      groups: 'account_security',
    })

    const operationEmit = vi.fn()
    const operationFilters = setup<FilterControls>(
      AdminLogFilters,
      {
        modelValue: { groups: 'account_security' },
        mode: 'operations',
        sources: ['problem', 'auth', 'user'],
        actions: [],
      },
      { expose: vi.fn(), emit: operationEmit },
    )
    operationFilters.updateSelection(
      { kind: 'source', value: 'auth', label: 'Login and tokens' },
      true,
    )
    expect(operationEmit).toHaveBeenLastCalledWith('update:modelValue', {
      groups: undefined,
      sources: 'auth',
      actions: undefined,
    })
  })

  it('classifies audit action details without changing operation labels', () => {
    const auditFilters = setup<FilterControls>(AdminLogFilters, {
      modelValue: {},
      mode: 'audit',
      sources: [],
      actions: [
        { source: 'auth', action: 'login_success' },
        { source: 'user', action: 'drive_upload' },
      ],
      groups: ['account_security', 'drive_operations'],
    })
    expect(
      auditFilters.actionOptions.value.map(({ detail }) => detail),
    ).toEqual([
      'adminLogs.groups.account_security',
      'adminLogs.groups.drive_operations',
    ])

    const operationFilters = setup<FilterControls>(AdminLogFilters, {
      modelValue: {},
      mode: 'operations',
      sources: ['user'],
      actions: [{ source: 'user', action: 'profile_update' }],
    })
    expect(operationFilters.actionOptions.value).toHaveLength(1)
    expect(operationFilters.actionOptions.value[0]?.detail).toBe(
      'adminLogs.source.user',
    )
  })

  it('groups children under major audit categories and preserves exact action selection', () => {
    const emit = vi.fn()
    const filters = setup<FilterControls>(
      AdminLogFilters,
      {
        modelValue: {},
        mode: 'audit',
        sources: ['auth', 'user', 'problem'],
        actions: [
          { source: 'auth', action: 'login_success' },
          { source: 'user', action: 'profile_update' },
          { source: 'user', action: 'drive_upload' },
          { source: 'problem', action: 'file_upload' },
        ],
        groups: ['account_security', 'drive_operations'],
      },
      { expose: vi.fn(), emit },
    )
    expect(
      filters.categories.value.map((category) => [
        category.value,
        category.children.map((child) => child.action),
      ]),
    ).toEqual([
      ['account_security', ['login_success', 'profile_update']],
      ['drive_operations', ['drive_upload']],
      ['problem', ['file_upload']],
    ])
    const partialSelection = setup<FilterControls>(AdminLogFilters, {
      modelValue: { actions: 'user:profile_update' },
      mode: 'audit',
      sources: ['auth', 'user', 'problem'],
      actions: [
        { source: 'auth', action: 'login_success' },
        { source: 'user', action: 'profile_update' },
        { source: 'user', action: 'drive_upload' },
        { source: 'problem', action: 'file_upload' },
      ],
      groups: ['account_security', 'drive_operations'],
    })
    expect(
      partialSelection.isIndeterminate(partialSelection.categories.value[0]!),
    ).toBe(true)
    const account = filters.categories.value[0]!
    filters.updateSelection(account, true)
    expect(emit).toHaveBeenLastCalledWith('update:modelValue', {
      groups: 'account_security',
      sources: undefined,
      actions: undefined,
    })
    const selectedParent = setup<FilterControls>(
      AdminLogFilters,
      {
        modelValue: { groups: 'account_security' },
        mode: 'audit',
        sources: ['auth', 'user', 'problem'],
        actions: [
          { source: 'auth', action: 'login_success' },
          { source: 'user', action: 'profile_update' },
          { source: 'user', action: 'drive_upload' },
          { source: 'problem', action: 'file_upload' },
        ],
        groups: ['account_security', 'drive_operations'],
      },
      { expose: vi.fn(), emit },
    )
    selectedParent.updateSelection(
      selectedParent.categories.value[0]!.children[0]!,
      false,
    )
    expect(emit).toHaveBeenLastCalledWith('update:modelValue', {
      groups: undefined,
      sources: undefined,
      actions: 'user:profile_update',
    })
  })

  it('keeps header state and clearing scoped to the full category while search narrows children', () => {
    const emit = vi.fn()
    const props = {
      mode: 'audit',
      sources: ['auth', 'user', 'problem'],
      actions: [
        { source: 'auth', action: 'login_success' },
        { source: 'user', action: 'profile_update' },
        { source: 'problem', action: 'file_upload' },
      ],
      groups: ['account_security', 'drive_operations'],
    }
    const partial = setup<FilterControls>(
      AdminLogFilters,
      {
        ...props,
        modelValue: { actions: 'auth:login_success' },
      },
      { expose: vi.fn(), emit },
    )
    partial.search.value = 'login_success'
    const filteredAccount = partial.filteredCategories.value[0]!
    expect(filteredAccount.children.map((child) => child.action)).toEqual([
      'login_success',
    ])
    expect(partial.isSelected(filteredAccount)).toBe(false)
    expect(partial.isIndeterminate(filteredAccount)).toBe(true)
    partial.updateSelection(filteredAccount, false)
    expect(emit).toHaveBeenLastCalledWith('update:modelValue', {
      groups: undefined,
      sources: undefined,
      actions: undefined,
    })

    const broad = setup<FilterControls>(
      AdminLogFilters,
      {
        ...props,
        modelValue: {
          groups: 'account_security',
          actions: 'auth:login_success,problem:file_upload',
        },
      },
      { expose: vi.fn(), emit },
    )
    broad.search.value = 'login_success'
    const searchedAccount = broad.filteredCategories.value[0]!
    expect(broad.isSelected(searchedAccount)).toBe(true)
    broad.updateSelection(searchedAccount.children[0]!, false)
    expect(emit).toHaveBeenLastCalledWith('update:modelValue', {
      groups: undefined,
      sources: undefined,
      actions: 'problem:file_upload,user:profile_update',
    })
  })
})
