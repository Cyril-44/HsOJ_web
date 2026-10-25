import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, ref, type Ref } from 'vue'
import type { ProblemDetail, ProblemUpdateRequest } from './types'

const mocks = vi.hoisted(() => ({
  update: vi.fn(),
  replaceBranch: vi.fn(),
  updateMeta: vi.fn(),
  publish: vi.fn(),
  readTestdata: vi.fn(),
  notices: vi.fn(),
}))
vi.mock('./api', () => ({ problemApi: mocks }))
vi.mock('./testdata-workspace', () => ({
  testdataWorkspaceApi: { read: mocks.readTestdata },
  workspaceFromSnapshot: vi.fn(),
  workspacePayload: vi.fn(),
}))
vi.mock('../submission/api', () => ({ submissionApi: {} }))
vi.mock('vue', async (importOriginal) => ({
  ...(await importOriginal<typeof import('vue')>()),
  onMounted: vi.fn(),
  onBeforeUnmount: vi.fn(),
  useId: () => 'editor-test',
  useSSRContext: () => ({ modules: new Set() }),
}))
vi.mock('vue-router', () => ({
  useRoute: () => ({
    path: '/problems/example/edit',
    params: { slug: 'example' },
    query: {},
  }),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  onBeforeRouteLeave: vi.fn(),
  onBeforeRouteUpdate: vi.fn(),
}))
vi.mock('vue-i18n', async (importOriginal) => ({
  ...(await importOriginal<typeof import('vue-i18n')>()),
  useI18n: () => ({ t: (key: string) => key }),
}))
vi.mock('../auth/stores/auth', () => ({
  useAuthStore: () => ({ user: { id: 'author', role: 'admin' } }),
}))
vi.mock('../../shared/i18n/useLocale', () => ({
  useLocale: () => ({ locale: ref('zh-CN') }),
}))
vi.mock('../../shared/domain/useDomain', () => ({
  useDomain: () => ({
    kind: ref('global'),
    apiDomainId: ref(undefined),
    domainPath: (path: string) => path,
  }),
}))
vi.mock('../../shared/navigation/usePageTitle', () => ({
  usePageTitle: vi.fn(),
}))
vi.mock('../../shared/notifications/notifications', async () => {
  const { customRef } = await import('vue')
  return {
    notify: mocks.notices,
    useNotificationMessage: () => {
      let value = ''
      return customRef<string>((track, trigger) => ({
        get: () => {
          track()
          return value
        },
        set: (next) => {
          value = next
          if (next) mocks.notices(next)
          trigger()
        },
      }))
    },
  }
})
vi.mock('./components/LanguageManager.vue', () => ({ default: {} }))
vi.mock('./components/TestdataWorkspacePanel.vue', () => ({ default: {} }))
vi.mock('./components/ProblemGrantsPanel.vue', () => ({ default: {} }))
vi.mock('./components/JudgeConfigEditor.vue', () => ({ default: {} }))
vi.mock('./components/StatementEditor.vue', () => ({ default: {} }))
vi.mock('./components/TagInput.vue', () => ({ default: {} }))
vi.mock('./components/RevisionHistoryDrawer.vue', () => ({ default: {} }))
vi.mock('../../shared/components/ReasonAction.vue', () => ({ default: {} }))
vi.mock('../../shared/components/ConfirmDialog.vue', () => ({ default: {} }))
import ProblemEditPage from '../../pages/ProblemEditPage.vue'

// Exercise the actual page setup and its save coordination, without a browser.
type Editor = {
  applyProblem: (detail: ProblemDetail) => void
  autosaveToServer: () => Promise<void>
  serverAutosaveTick: () => void
  save: (reason: string, publish: boolean) => Promise<void>
  branchForms: Ref<import('./statement').BranchDraft[]>
  problem: Ref<ProblemDetail>
  languageDraft: Ref<ProblemDetail['languages']>
  configDrafts: Ref<Record<string, import('./judge-config').JudgeConfig>>
  isLoading: Ref<boolean>
  isSaving: Ref<boolean>
  selectedBranchId: Ref<string>
  editorPanel: Ref<string>
}
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value))
const deferred = <T>() => {
  let resolve!: (value: T) => void
  let reject!: (cause: Error) => void
  const promise = new Promise<T>((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}
function fixture() {
  return {
    id: 'problem',
    slug: 'example',
    bankId: 'bank',
    ownerId: 'author',
    permissions: { edit: true, assignPermissions: true },
    tags: [],
    difficulty: 0,
    languages: ['14', '17', '20'].map((version) => ({
      language: 'cpp',
      version,
    })),
    currentRevisionId: 'initial',
    currentRevision: {
      id: 'initial',
      revisionNo: 1,
      typeCode: 'traditional',
      typeConfig: {},
      timeLimitMs: 1000,
      memoryLimitKb: 262144,
      state: 'active',
      branches: ['Default', 'English'].map((branch) => ({
        branch,
        language: 'en-US',
        title: branch,
        statementMode: 'markdown',
        statement: 'initial text',
      })),
    },
    grants: [],
    revisions: [],
  } as unknown as ProblemDetail
}
const scopes: ReturnType<typeof effectScope>[] = []
afterEach(() => {
  scopes.splice(0).forEach((scope) => scope.stop())
})
function editor() {
  const component = ProblemEditPage as unknown as {
    setup: (props: object, context: object) => Editor
  }
  const scope = effectScope()
  scopes.push(scope)
  const state = scope.run(() => component.setup({}, { expose: vi.fn() }))!
  state.applyProblem(fixture())
  state.isLoading.value = false
  return state
}
function updated(
  current: ProblemDetail,
  patch: Partial<ProblemUpdateRequest> = {},
) {
  return clone({
    ...current,
    currentRevision: {
      ...current.currentRevision,
      ...patch,
      id: 'saved',
      state: 'draft',
      revisionNo: 2,
    },
  }) as ProblemDetail
}
beforeEach(() => {
  vi.clearAllMocks()
  const storage = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  })
})

describe('statement background saves', () => {
  it('preserves live branch objects, new content, active branch and metadata through delayed responses', async () => {
    const state = editor()
    const forms = state.branchForms.value
    forms[0].title = 'first snapshot'
    state.languageDraft.value = state.languageDraft.value!.slice(1)
    const revision = deferred<ProblemDetail>(),
      metadata = deferred<ProblemDetail>()
    const saved = updated(state.problem.value, {
      branches: [
        {
          ...state.problem.value.currentRevision.branches[0],
          title: 'first snapshot',
        },
        state.problem.value.currentRevision.branches[1],
      ],
    })
    mocks.replaceBranch.mockReturnValueOnce(revision.promise)
    mocks.updateMeta.mockReturnValueOnce(metadata.promise)
    const saving = state.autosaveToServer()
    expect(state.isSaving.value).toBe(false)
    forms[0].title = 'newer typing'
    forms[0].drafts.markdown!.statement = 'more markdown'
    forms[1].title = 'English edited during save'
    state.selectedBranchId.value = forms[1].id
    state.languageDraft.value = state.languageDraft.value!.slice(1)
    state.configDrafts.value.traditional = { checker: { kind: 'token' } }
    state.editorPanel.value = 'config'
    revision.resolve(saved)
    await vi.waitFor(() => expect(mocks.updateMeta).toHaveBeenCalledOnce())
    expect(mocks.updateMeta.mock.calls[0][1].languages).toHaveLength(2)
    metadata.resolve({
      ...saved,
      languages: mocks.updateMeta.mock.calls[0][1].languages,
    })
    await saving
    expect(state.branchForms.value).toBe(forms)
    expect(forms[0].title).toBe('newer typing')
    expect(forms[0].drafts.markdown!.statement).toBe('more markdown')
    expect(forms[1].title).toBe('English edited during save')
    expect(state.selectedBranchId.value).toBe(forms[1].id)
    expect(state.editorPanel.value).toBe('config')
    expect(state.languageDraft.value).toHaveLength(1)
    expect(state.configDrafts.value.traditional.checker).toEqual({
      kind: 'token',
    })
    expect(state.problem.value.currentRevision.id).toBe('saved')
    expect(
      localStorage.getItem('oj.problem-draft-v2:author:example'),
    ).toContain('more markdown')
    expect(mocks.notices).not.toHaveBeenCalled()
    expect(mocks.publish).not.toHaveBeenCalled()
  })

  it('retains local input on a failed save and retries the newest snapshot', async () => {
    const state = editor()
    state.branchForms.value[0].title = 'failed snapshot'
    const pending = deferred<ProblemDetail>()
    mocks.replaceBranch.mockReturnValueOnce(pending.promise)
    const saving = state.autosaveToServer()
    state.branchForms.value[0].title = 'typed after request'
    pending.reject(new Error('offline'))
    await saving
    expect(state.problem.value.currentRevision.id).toBe('initial')
    expect(
      localStorage.getItem('oj.problem-draft-v2:author:example'),
    ).toContain('typed after request')
    mocks.replaceBranch.mockResolvedValueOnce(
      updated(state.problem.value, {
        branches: [
          {
            ...state.problem.value.currentRevision.branches[0],
            title: 'typed after request',
          },
          state.problem.value.currentRevision.branches[1],
        ],
      }),
    )
    await state.autosaveToServer()
    expect(mocks.replaceBranch.mock.calls[1][1].title).toBe(
      'typed after request',
    )
    expect(state.branchForms.value[0].title).toBe('typed after request')
    expect(
      localStorage.getItem('oj.problem-draft-v2:author:example'),
    ).toBeNull()
    expect(mocks.notices).not.toHaveBeenCalled()
  })

  it('keeps invalid drafts silent without changing the active tab or branch', async () => {
    const state = editor()
    state.branchForms.value[0].title = ''
    state.selectedBranchId.value = state.branchForms.value[1].id
    state.editorPanel.value = 'config'
    await state.autosaveToServer()
    expect(state.editorPanel.value).toBe('config')
    expect(state.selectedBranchId.value).toBe(state.branchForms.value[1].id)
    expect(mocks.replaceBranch).not.toHaveBeenCalled()
    expect(mocks.update).not.toHaveBeenCalled()
    expect(mocks.notices).not.toHaveBeenCalled()
  })

  it('serializes manual publication after the in-flight autosave and writes the latest input', async () => {
    const state = editor()
    state.branchForms.value[0].title = 'autosave snapshot'
    const pending = deferred<ProblemDetail>()
    const initial = state.problem.value
    const saved = updated(initial, {
      branches: [
        { ...initial.currentRevision.branches[0], title: 'autosave snapshot' },
        initial.currentRevision.branches[1],
      ],
    })
    mocks.replaceBranch
      .mockReturnValueOnce(pending.promise)
      .mockImplementationOnce((_slug, branch) =>
        Promise.resolve(
          updated(saved, {
            branches: [branch, initial.currentRevision.branches[1]],
          }),
        ),
      )
    mocks.publish.mockImplementation(() =>
      Promise.resolve({
        ...state.problem.value,
        currentRevision: {
          ...state.problem.value.currentRevision,
          state: 'active',
          publishedAt: '2026-10-25T00:00:00Z',
        },
      }),
    )
    mocks.readTestdata.mockResolvedValue({ groups: [] })
    state.serverAutosaveTick()
    state.serverAutosaveTick()
    expect(mocks.replaceBranch).toHaveBeenCalledOnce()
    state.branchForms.value[0].title = 'latest manual input'
    const publication = state.save('publish explicitly', true)
    expect(mocks.publish).not.toHaveBeenCalled()
    pending.resolve(saved)
    await publication
    expect(mocks.replaceBranch.mock.calls[1][1].title).toBe(
      'latest manual input',
    )
    expect(mocks.publish).toHaveBeenCalledOnce()
    expect(state.problem.value.currentRevision.branches[0].title).toBe(
      'latest manual input',
    )
  })

  it('acknowledges canonicalized asset UUIDs without replacing text or creating repeated revisions', async () => {
    const state = editor()
    state.configDrafts.value.traditional = {
      checker: { kind: 'testlib', source: { text: 'int main() {}' } },
    }
    const saved = updated(state.problem.value, {
      typeConfig: {
        checker: {
          kind: 'testlib',
          source: { fileId: '00000000-0000-4000-8000-000000000001' },
        },
      },
    })
    mocks.update.mockResolvedValue(saved)
    await state.autosaveToServer()
    expect(state.configDrafts.value.traditional.checker).toEqual({
      kind: 'testlib',
      source: { text: 'int main() {}' },
    })
    state.serverAutosaveTick()
    expect(mocks.update).toHaveBeenCalledOnce()
    expect(mocks.notices).not.toHaveBeenCalled()
  })

  it('preserves branch deletion and order when one remaining branch also changes', async () => {
    const state = editor()
    state.branchForms.value.splice(0, 1)
    state.branchForms.value[0].title = 'remaining branch edited'
    mocks.update.mockImplementation((_slug, payload) =>
      Promise.resolve(updated(state.problem.value, payload)),
    )
    await state.autosaveToServer()
    expect(mocks.replaceBranch).not.toHaveBeenCalled()
    expect(mocks.update.mock.calls[0][1].branches).toMatchObject([
      { branch: 'English', title: 'remaining branch edited' },
    ])
    expect(state.problem.value.currentRevision.branches).toHaveLength(1)
  })
})
