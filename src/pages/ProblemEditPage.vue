<script setup lang="ts">
import {
  notify,
  useNotificationMessage,
} from '../shared/notifications/notifications'
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  provide,
  ref,
  watch,
} from 'vue'
import {
  onBeforeRouteLeave,
  onBeforeRouteUpdate,
  useRoute,
  useRouter,
} from 'vue-router'
import { useI18n } from 'vue-i18n'
import { problemApi } from '../features/problem/api'
import { uploadQueue } from '../features/file/upload-jobs'
import { submissionApi } from '../features/submission/api'
import type {
  LanguageCatalogEntry,
  LocalizedContent,
  ProblemBank,
  ProblemEditorSnapshot,
  ProblemDifficulty,
  ProblemLanguage,
  ProblemHistorySection,
  SectionRevision,
  ProblemType,
} from '../features/problem/types'
import LanguageManager from '../features/problem/components/LanguageManager.vue'
import TestdataWorkspacePanel from '../features/problem/components/TestdataWorkspacePanel.vue'
import ProblemGrantsPanel from '../features/problem/components/ProblemGrantsPanel.vue'
import { DEFAULT_PROBLEM_LANGUAGES } from '../features/problem/problem-languages'
import { validateSlug } from '../shared/forms/validation'
import { getApiErrorMessage } from '../shared/api/http'
import JudgeConfigEditor from '../features/problem/components/JudgeConfigEditor.vue'
import {
  assignJudgeAsset,
  type JudgeAssetRole,
  defaultJudgeConfig,
  serializeJudgeConfig,
  type JudgeConfig,
} from '../features/problem/judge-config'
import StatementEditor from '../features/problem/components/StatementEditor.vue'
import TagInput from '../features/problem/components/TagInput.vue'
import {
  createBranchDraft,
  selectContent,
  serializeBranches,
  activeDraft,
  reconcileContent,
  validBranchName,
  type BranchDraft,
} from '../features/problem/statement'
import ReasonAction from '../shared/components/ReasonAction.vue'
import IconButton from '../shared/components/IconButton.vue'
import { useAuthStore } from '../features/auth/stores/auth'
import { hasSitePermission } from '../shared/domain/permission'
import { useLocale } from '../shared/i18n/useLocale'
import { useWorkspace } from '../shared/domain/useWorkspace'
import { usePageTitle } from '../shared/navigation/usePageTitle'
import {
  ProblemEditorSession,
  editorSessionKey,
  type EditorChanges,
} from '../features/problem/editor-session'
import {
  canManageProblem,
  canAssignProblemPermissions,
} from '../features/problem/can-manage'
import RevisionHistoryDrawer from '../features/problem/components/RevisionHistoryDrawer.vue'
import ProblemForkDialog from '../features/problem/components/ProblemForkDialog.vue'
import ProblemSlugDialog from '../features/problem/components/ProblemSlugDialog.vue'
import ConfirmDialog from '../shared/components/ConfirmDialog.vue'

const route = useRoute()
const router = useRouter()
const { t } = useI18n()
const { locale } = useLocale()
const auth = useAuthStore()
const { workspacePath, teamId, isTeamWorkspace } = useWorkspace()
const coordinator = new ProblemEditorSession()
provide(editorSessionKey, coordinator)
const testdataVisited = ref(false)
const slug = computed(() =>
  route.params.slug ? String(route.params.slug) : '',
)
const isNew = computed(() => route.path.endsWith('/new'))

// ── 选项卡：题面 / 题目配置 / 测试数据（历史在右侧抽屉） ──
// ?tab= 进入时读取一次（/testdata 旧地址重定向会带上 tab=testdata）；
// 切换选项卡用 router.replace 同步进网址（可收藏/分享定位），默认页不
// 写参数保持 URL 干净；replace 不产生历史记录，也不会重挂页面组件。
const EDITOR_TABS = ['statement', 'config', 'testdata', 'grants'] as const
type EditorPanel = (typeof EDITOR_TABS)[number]
function initialPanel(): EditorPanel {
  const tab = typeof route.query.tab === 'string' ? route.query.tab : ''
  if (
    (EDITOR_TABS as readonly string[]).includes(tab) &&
    !(isNew.value && tab === 'testdata')
  )
    return tab as EditorPanel
  return 'statement'
}
const editorPanel = ref<EditorPanel>(initialPanel())
watch(
  editorPanel,
  (value) => {
    if (value === 'testdata') testdataVisited.value = true
  },
  { immediate: true },
)
watch(isNew, (value) => {
  // 新建态只编辑题面；创建完成后仍停在题面（完整配置随之可见）。
  if (value) editorPanel.value = 'statement'
})
watch(editorPanel, (tab) => {
  const query = { ...route.query }
  if (tab === (isNew.value ? 'config' : 'statement')) delete query.tab
  else query.tab = tab
  void router.replace({ query })
})

/** 返回链接固定跳转：已有题目 → 题目详情页；新建 → 题目列表。
 * 不做 history.back（从列表进入时会回到列表而非题目，且方向不可预期）；
 * 未保存内容仍由 onBeforeRouteLeave 守卫拦截确认。 */
const backTarget = computed(() =>
  isNew.value
    ? workspacePath('/problems')
    : workspacePath(`/problems/${slug.value}`),
)
function goBack() {
  void router.push(backTarget.value)
}

const banks = ref<ProblemBank[]>([])
const banksLoaded = ref(false)
const selectableBanks = computed(() =>
  isNew.value
    ? banks.value.filter((bank) => bank.kind === 'local' && bank.isEnabled)
    : problem.value
      ? [problem.value.bank]
      : [],
)
const types = ref<ProblemType[]>([])
const problem = ref<ProblemEditorSnapshot | null>(null)
usePageTitle(
  () =>
    selectContent(problem.value?.currentRevision?.branches ?? [], '')?.title,
)
const slugValue = ref('')
const bankId = ref('')
const typeCode = ref('traditional')
/** 时空限制不再在配置页编辑（统一在测试数据页按 题目→组→测试点 层级设置）；
 * 这里只保留题目修订当前值，供保存载荷与测试数据面板展示继承基准。 */
const timeLimitMs = ref(1000)
const memoryLimitKb = ref(262144)
const configDrafts = ref<Record<string, JudgeConfig>>({ traditional: {} })
watch(
  typeCode,
  (code) => {
    configDrafts.value[code] ??= defaultJudgeConfig(code)
  },
  { flush: 'sync', immediate: true },
)
const typeConfig = computed({
  get: () => configDrafts.value[typeCode.value],
  set: (value: JudgeConfig) => {
    configDrafts.value[typeCode.value] = value
  },
})
const configUploads = ref(0)
/** 文件树右键「设为交互库/前置/后置代码」：写入当前题型的评测配置草稿
 * （不直接保存；随下一次保存/发布生效，配置页可见）。 */
function applyJudgeAsset(
  role: JudgeAssetRole,
  file: { id: string; path: string },
) {
  const key = typeCode.value
  configDrafts.value[key] ??= defaultJudgeConfig(key)
  const current = { ...configDrafts.value[key]! }
  try {
    assignJudgeAsset(current, role, file)
  } catch (error) {
    notify(
      t(error instanceof Error ? error.message : 'judgeConfig.invalid'),
      'error',
    )
    return
  }
  configDrafts.value = { ...configDrafts.value, [key]: current }
  notify(t('problemFiles.judgeAssetSet', { path: file.path }), 'success')
}

function configBusy(busy: boolean) {
  configUploads.value = Math.max(0, configUploads.value + (busy ? 1 : -1))
}
/**
 * 标签、难度与语言在编辑页暂存，
 * 与题面、配置共用编辑队列，仅通过统一 editor PATCH 保存变化部分。
 */
const tagDraft = ref<string[]>([])
const difficulty = ref<ProblemDifficulty>(0)
/** 可用语言列表草稿；空数组表示不允许提交或在线运行。 */
const languageDraft = ref<ProblemLanguage[]>(
  DEFAULT_PROBLEM_LANGUAGES.map((l) => ({ ...l })),
)
const languageCatalog = ref<LanguageCatalogEntry[]>([])

function metaChanged(): boolean {
  if (!problem.value)
    return (
      tagDraft.value.length > 0 ||
      difficulty.value !== 0 ||
      languageDraft.value.length > 0
    )
  return (
    !sameJson(tagDraft.value, problem.value.tags ?? []) ||
    difficulty.value !== (problem.value.difficulty ?? 0) ||
    !sameJson(languageDraft.value, problem.value.languages ?? [])
  )
}

type MetaDrafts = {
  tags: string[]
  difficulty: ProblemDifficulty
  languages: ProblemLanguage[]
}
function snapshotMetaDrafts(): MetaDrafts {
  return {
    tags: [...tagDraft.value],
    difficulty: difficulty.value,
    languages: languageDraft.value.map((item) => ({ ...item })),
  }
}

const branchForms = ref<BranchDraft[]>([])
/** Stable identity for a queued explicit default change; names may be edited before capture. */
const requestedDefaultBranchId = ref('')
/* 页签内联改名：双击进入编辑，Enter/失焦提交，Esc 取消。 */
const renamingId = ref('')
const renameDraft = ref('')
function startRename(form: BranchDraft) {
  renamingId.value = form.id
  renameDraft.value = form.branch
  nextTick(() => {
    const inputs = document.querySelectorAll<HTMLInputElement>(
      '.branch-rename-input',
    )
    inputs[inputs.length - 1]?.focus()
    inputs[inputs.length - 1]?.select()
  })
}
function commitRename() {
  const form = branchForms.value.find((item) => item.id === renamingId.value)
  const name = renameDraft.value.trim()
  if (
    form &&
    name &&
    !branchForms.value.some(
      (item) => item.id !== form.id && item.branch === name,
    )
  ) {
    form.branch = name
  } else if (form && !name) {
    // 空名不提交：保留原名。
  }
  renamingId.value = ''
}
function cancelRename() {
  renamingId.value = ''
}
/** 选中态挂在稳定 id 上：重命名分支不会把面板甩回第一个分支。 */
const selectedBranchId = ref('')
const titleInput = ref<HTMLInputElement | null>(null)

const isLoading = ref(true)
const isSaving = ref(false)
const localRecoveryConflict = ref(false)
let editorSession = 0
// The API materializes inline judge assets to UUIDs; compare against the
// acknowledged input without replacing the editor with canonical response data.
const acknowledgedJudgeConfig = ref<JudgeConfig | null>(null)
/** 非抛错版分区脏检查：支持按题面/配置独立判断与远程同步。 */
const statementDirty = computed(() => {
  const revision = problem.value?.currentRevision
  if (!revision) return false
  return !sameJson(
    normalizedBranches.value,
    serializeBranches(buildBranchDrafts(revision.branches)),
  )
})
const configDirty = computed(() => {
  const revision = problem.value?.currentRevision
  if (!revision) return false
  if (typeCode.value !== revision.typeCode) return true
  if (
    timeLimitMs.value !== revision.timeLimitMs ||
    memoryLimitKb.value !== revision.memoryLimitKb
  )
    return true
  try {
    if (
      !sameJson(
        serializeJudgeConfig(typeCode.value, typeConfig.value),
        acknowledgedJudgeConfig.value ?? revision.typeConfig ?? {},
      )
    )
      return true
  } catch {
    return true
  }
  return metaChanged()
})
const revisionDirty = computed(() => statementDirty.value || configDirty.value)
/** 出题人/管理员/被授权者才可保存（后端仍是最终权威）。 */
const canManage = computed(() => canManageProblem(problem.value, auth.user))
const canAssignGrants = computed(() =>
  canAssignProblemPermissions(problem.value, auth.user),
)
watch([canAssignGrants, problem], ([allowed, loaded]) => {
  if (loaded && !allowed && editorPanel.value === 'grants')
    editorPanel.value = 'config'
})
const restoringRevisionId = ref('')
const aclRefreshKey = ref(0)
function applyACLHead(revision: number, ownerId?: string) {
  const current = problem.value
  if (!current || revision < (current.sectionVersions?.acl ?? 0)) return
  if (ownerId) current.ownerId = ownerId
  coordinator.acceptSectionVersion('acl', revision)
  current.sectionVersions = { ...current.sectionVersions, acl: revision }
}
const forkDialog = ref<InstanceType<typeof ProblemForkDialog> | null>(null)
const slugDialog = ref<InstanceType<typeof ProblemSlugDialog> | null>(null)
const fileIOEnabled = computed({
  get: () => Boolean(typeConfig.value.fileIO),
  set: (enabled: boolean) => {
    if (enabled) {
      if (!typeConfig.value.fileIO) {
        typeConfig.value.fileIO = { input: '', output: '' }
      }
    } else {
      delete typeConfig.value.fileIO
    }
  },
})
const fileIOInput = computed({
  get: () => typeConfig.value.fileIO?.input ?? '',
  set: (value: string) => {
    if (typeConfig.value.fileIO) typeConfig.value.fileIO.input = value
  },
})
const fileIOOutput = computed({
  get: () => typeConfig.value.fileIO?.output ?? '',
  set: (value: string) => {
    if (typeConfig.value.fileIO) typeConfig.value.fileIO.output = value
  },
})
const errorMessage = useNotificationMessage('error')
const successMessage = useNotificationMessage('success')

const normalizedBranches = computed(() => serializeBranches(branchForms.value))
/** 右侧历史抽屉（修订列表 + 题面/配置/数据只读预览）。 */
const historyOpen = ref(false)
const selectedForm = computed(
  () =>
    branchForms.value.find((item) => item.id === selectedBranchId.value) ??
    branchForms.value[0],
)
function parseTypeConfig(): JudgeConfig {
  try {
    return serializeJudgeConfig(typeCode.value, typeConfig.value)
  } catch (error) {
    throw new Error(
      t(error instanceof Error ? error.message : 'judgeConfig.invalid'),
    )
  }
}

function sameJson(left: unknown, right: unknown) {
  return JSON.stringify(left) === JSON.stringify(right)
}

/** 从修订分支构建草稿（顺序即展示顺序，第一个为默认分支）。 */
function buildBranchDrafts(contents: LocalizedContent[]) {
  return contents.map((item) => createBranchDraft(item.branch, item))
}
/** 新分支自动命名：分支 N（N 取不冲突的最小序号）。 */
function nextBranchName() {
  for (let n = branchForms.value.length + 1; ; n++) {
    const candidate = t('problemEditor.newBranchName', { n })
    if (!branchForms.value.some((item) => item.branch === candidate))
      return candidate
  }
}
function addBranch() {
  const draft = createBranchDraft(nextBranchName())
  branchForms.value.push(draft)
  selectedBranchId.value = draft.id
}
function removeBranch(draft: BranchDraft) {
  if (branchForms.value.length <= 1) return
  const index = branchForms.value.indexOf(draft)
  branchForms.value.splice(index, 1)
  if (requestedDefaultBranchId.value === draft.id)
    requestedDefaultBranchId.value = ''
  if (selectedBranchId.value === draft.id)
    selectedBranchId.value = branchForms.value[Math.max(0, index - 1)].id
}
function setDefaultBranch(draft: BranchDraft) {
  const index = branchForms.value.indexOf(draft)
  if (index <= 0) return
  branchForms.value.splice(index, 1)
  branchForms.value.unshift(draft)
  requestedDefaultBranchId.value = draft.id
}
/** 分支排序：分支页签横向排列，左右移动调整顺序（最左为默认分支）。 */
function moveBranch(draft: BranchDraft, delta: -1 | 1) {
  const index = branchForms.value.indexOf(draft)
  const target = index + delta
  if (index < 0 || target < 0 || target >= branchForms.value.length) return
  ;[branchForms.value[index], branchForms.value[target]] = [
    branchForms.value[target],
    branchForms.value[index],
  ]
  if (branchForms.value[0]?.id !== requestedDefaultBranchId.value)
    requestedDefaultBranchId.value = ''
}
function validateLocaleForms(focusInvalid = true) {
  if (!branchForms.value.length) throw new Error(t('statement.branchRequired'))
  const untitled = branchForms.value.find((item) => !item.title.trim())
  if (untitled) {
    if (focusInvalid) {
      selectedBranchId.value = untitled.id
      editorPanel.value = 'statement'
      void nextTick(() => titleInput.value?.focus())
    }
    throw new Error(t('statement.titleRequired'))
  }
  const names = new Set<string>()
  for (const draft of branchForms.value) {
    if (!validBranchName(draft.branch))
      throw new Error(t('problemEditor.errors.branchNameInvalid'))
    if (names.has(draft.branch))
      throw new Error(
        t('problemEditor.errors.branchNameDuplicate', { branch: draft.branch }),
      )
    names.add(draft.branch)
  }
  for (const content of normalizedBranches.value) {
    if (content.statementMode === 'custom' && !content.sections?.length)
      throw new Error(t('statement.sectionRequired'))
    const ids =
      content.statementMode === 'pdf'
        ? [content.pdfFileId]
        : (content.sections ?? []).flatMap((section) =>
            section.type === 'pdf' ? [section.pdfFileId] : [],
          )
    if (
      ids.some(
        (id) =>
          !id ||
          !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
            id,
          ),
      )
    )
      throw new Error(t('files.invalidId'))
  }
}

// ── 手稿自动保存：60s 一拍写入 localStorage，成功保存后清除 ──
const DRAFT_INTERVAL_MS = 60_000
const restoredDraftAt = ref<number | null>(null)
let draftBaseline = ''
let draftSavedSnapshot = ''
let draftTimer = 0
function problemDraftKey(identity: string) {
  return `oj.problem-draft-v2:${auth.user?.id ?? 'anonymous'}:${identity}`
}
const draftKey = computed(() =>
  problemDraftKey(isNew.value ? 'new' : problem.value?.id ?? 'loading'),
)
function serializeDraftState() {
  return {
    slugValue: slugValue.value,
    bankId: bankId.value,
    typeCode: typeCode.value,
    timeLimitMs: timeLimitMs.value,
    memoryLimitKb: memoryLimitKb.value,
    configDrafts: configDrafts.value,
    tagDraft: tagDraft.value,
    difficulty: difficulty.value,
    languageDraft: languageDraft.value,
    branchForms: branchForms.value,
  }
}
function resetDraftBaseline() {
  draftBaseline = JSON.stringify(serializeDraftState())
  draftSavedSnapshot = ''
}
function clearDraftStash(key = draftKey.value) {
  localStorage.removeItem(key)
  resetDraftBaseline()
}
function autosaveTick() {
  if (
    isLoading.value ||
    isSaving.value ||
    restoringRevisionId.value ||
    configUploads.value > 0
  )
    return
  const snapshot = JSON.stringify(serializeDraftState())
  if (snapshot === draftBaseline || snapshot === draftSavedSnapshot) return
  try {
    localStorage.setItem(
      draftKey.value,
      JSON.stringify({
        state: JSON.parse(snapshot),
        baseRevision: coordinator.version.value,
        savedAt: Date.now(),
      }),
    )
    draftSavedSnapshot = snapshot
  } catch {
    // 存储配额等异常不阻断编辑。
  }
}
/** 恢复自动保存的手稿（与服务端内容一致时直接清掉）。 */
function applyRestoredDraft(raw: string) {
  try {
    const parsed = JSON.parse(raw) as {
      state?: Partial<ReturnType<typeof serializeDraftState>>
      baseRevision?: number
      savedAt?: number
    }
    const state = parsed.state
    if (!state || !Array.isArray(state.branchForms)) return
    if (JSON.stringify(state) === JSON.stringify(serializeDraftState())) {
      localStorage.removeItem(draftKey.value)
      return
    }
    requestedDefaultBranchId.value = ''
    localRecoveryConflict.value =
      !isNew.value && parsed.baseRevision !== coordinator.version.value
    if (typeof state.slugValue === 'string') slugValue.value = state.slugValue
    if (typeof state.bankId === 'string') bankId.value = state.bankId
    if (typeof state.typeCode === 'string') typeCode.value = state.typeCode
    if (state.configDrafts)
      configDrafts.value = {
        ...configDrafts.value,
        ...(state.configDrafts as Record<string, JudgeConfig>),
      }
    if (typeof state.timeLimitMs === 'number')
      timeLimitMs.value = state.timeLimitMs
    if (typeof state.memoryLimitKb === 'number')
      memoryLimitKb.value = state.memoryLimitKb
    if (Array.isArray(state.tagDraft)) tagDraft.value = state.tagDraft
    if (typeof state.difficulty === 'number')
      difficulty.value = state.difficulty
    if (Array.isArray(state.languageDraft))
      languageDraft.value = state.languageDraft
    branchForms.value = state.branchForms
    selectedBranchId.value =
      branchForms.value.find(
        (item) => item.branch === selectedForm.value?.branch,
      )?.id ??
      branchForms.value[0]?.id ??
      ''
    restoredDraftAt.value = parsed.savedAt ?? Date.now()
    draftSavedSnapshot = JSON.stringify(serializeDraftState())
  } catch {
    localStorage.removeItem(draftKey.value)
  }
}

function normalizeNewBankSelection() {
  if (!isNew.value || !banksLoaded.value) return
  const enabled = selectableBanks.value
  if (enabled.some((bank) => bank.id === bankId.value)) return
  bankId.value =
    enabled.find((bank) => bank.isPrimary)?.id ?? enabled[0]?.id ?? ''
}
function useRecoveredDraft() {
  localRecoveryConflict.value = false
  coordinator.schedule()
}
async function discardDraft() {
  await coordinator.idle()
  localRecoveryConflict.value = false
  restoredDraftAt.value = null
  clearDraftStash()
  isLoading.value = true
  await load()
}

function applyProblem(detail: ProblemEditorSnapshot, clearStash = true) {
  requestedDefaultBranchId.value = ''
  acknowledgedJudgeConfig.value = null
  problem.value = detail
  const revision = detail.currentRevision
  coordinator.reset(
    detail.slug,
    detail.currentRevision.revisionNo,
    detail.sectionVersions,
  )
  slugValue.value = detail.slug
  bankId.value = detail.bankId
  typeCode.value = revision.typeCode
  timeLimitMs.value = revision.timeLimitMs
  memoryLimitKb.value = revision.memoryLimitKb
  tagDraft.value = [...(detail.tags ?? [])]
  difficulty.value = detail.difficulty ?? 0
  languageDraft.value = (detail.languages ?? []).map((item) => ({ ...item }))
  configDrafts.value = {
    [revision.typeCode]: {
      ...defaultJudgeConfig(revision.typeCode),
      ...JSON.parse(JSON.stringify(revision.typeConfig ?? {})),
    },
  }
  const nextForms = buildBranchDrafts(revision.branches)
  for (const draft of nextForms) {
    const previous = branchForms.value.find(
      (item) => item.branch === draft.branch,
    )
    if (previous) draft.id = previous.id
    if (previous && previous.mode === draft.mode)
      reconcileContent(activeDraft(previous), draft.drafts[draft.mode]!)
  }
  branchForms.value = nextForms
  if (!nextForms.some((item) => item.id === selectedBranchId.value))
    selectedBranchId.value =
      nextForms.find((item) => item.branch === selectedForm.value?.branch)
        ?.id ??
      nextForms[0]?.id ??
      ''
  // 服务端已确认的内容落地后，手稿即失效。
  if (clearStash) clearDraftStash()
}

const initialLoadFailed = ref(false)
const referencesLoading = ref(false)
const referenceError = ref('')
async function loadReferenceData(session = editorSession) {
  referencesLoading.value = true
  referenceError.value = ''
  banksLoaded.value = false
  const jobs = [
    problemApi.banks().then((result) => {
      if (session === editorSession) {
        banks.value = result.items
        banksLoaded.value = true
      }
    }),
    problemApi.types().then((result) => {
      if (session === editorSession)
        types.value = result.items.filter((item) => item.isEnabled)
    }),
    problemApi.languageCatalog().then((result) => {
      if (session === editorSession) languageCatalog.value = result.items
    }),
  ]
  const results = await Promise.allSettled(jobs)
  if (session !== editorSession) return
  const failure = results.find((result) => result.status === 'rejected')
  if (failure?.status === 'rejected')
    referenceError.value = getApiErrorMessage(failure.reason)
  normalizeNewBankSelection()
  referencesLoading.value = false
}

async function load() {
  const session = ++editorSession
  const target = slug.value
  initialLoadFailed.value = false
  isLoading.value = true
  problem.value = null
  errorMessage.value = ''
  let rawDraft = isNew.value ? localStorage.getItem(draftKey.value) : null
  const references = loadReferenceData(session)
  try {
    if (isNew.value) {
      await references
      if (session !== editorSession) return
      requestedDefaultBranchId.value = ''
      slugValue.value = ''
      bankId.value = ''
      normalizeNewBankSelection()
      typeCode.value = types.value[0]?.code ?? 'traditional'
      const seed = createBranchDraft('Default')
      seed.language = locale.value
      branchForms.value = [seed]
      selectedBranchId.value = seed.id
      tagDraft.value = []
      difficulty.value = 0
      languageDraft.value = DEFAULT_PROBLEM_LANGUAGES.map((item) => ({
        ...item,
      }))
    } else {
      const snapshot = await problemApi.editor(target)
      if (session !== editorSession) return
      applyProblem(snapshot, false)
      rawDraft = localStorage.getItem(draftKey.value)
    }
    draftBaseline = JSON.stringify(serializeDraftState())
    draftSavedSnapshot = ''
    if (rawDraft) applyRestoredDraft(rawDraft)
    normalizeNewBankSelection()
  } catch (error: unknown) {
    if (session !== editorSession) return
    initialLoadFailed.value = true
    errorMessage.value = getApiErrorMessage(
      error,
      t('problemEditor.errors.loadFailed'),
    )
  } finally {
    if (session === editorSession) isLoading.value = false
  }
}

function buildStatementChanges(
  focusInvalid = true,
): Pick<EditorChanges, 'branches' | 'defaultBranch'> | null {
  const revision = problem.value?.currentRevision
  if (!revision) throw new Error(t('problemEditor.errors.notLoaded'))
  if (!statementDirty.value) return null
  validateLocaleForms(focusInvalid)
  return { branches: normalizedBranches.value }
}

function buildConfigChanges(): Omit<EditorChanges, 'branches' | 'testdata'> | null {
  const revision = problem.value?.currentRevision
  if (!revision) throw new Error(t('problemEditor.errors.notLoaded'))
  if (!configDirty.value) return null

  const config = parseTypeConfig()
  const payload: Omit<EditorChanges, 'branches' | 'testdata'> = {}

  if (timeLimitMs.value !== revision.timeLimitMs)
    payload.timeLimitMs = timeLimitMs.value
  if (memoryLimitKb.value !== revision.memoryLimitKb)
    payload.memoryLimitKb = memoryLimitKb.value

  // 可见性不在此修改：由归属域推导（object-visibility.ts），跨域公开走管理员 expose。
  if (typeCode.value !== revision.typeCode) payload.typeCode = typeCode.value
  if (
    !sameJson(
      config,
      acknowledgedJudgeConfig.value ?? revision.typeConfig ?? {},
    )
  )
    payload.typeConfig = config
  if (metaChanged()) payload.metadata = snapshotMetaDrafts()

  return Object.keys(payload).length > 0 ? payload : null
}

function draftReason() {
  return t('problemEditor.reasons.draft')
}

function publishReason() {
  return t('problemEditor.reasons.publish')
}

function applyAcceptedHeader(
  current: ProblemEditorSnapshot,
  ack: import('../features/problem/editor-session').EditorAcknowledgement,
) {
  current.currentRevisionId = ack.revisionId
  current.currentRevision.id = ack.revisionId
  current.currentRevision.revisionNo = ack.version
  current.sectionVersions = {
    ...(current.sectionVersions ?? {}),
    ...coordinator.sectionVersions.value,
  }
  current.currentRevision.state = 'draft'
  if (!revisionDirty.value) clearDraftStash()
}

function canAutoCapture(strict: boolean): boolean {
  if (localRecoveryConflict.value) {
    if (strict) throw new Error(t('problemScope.recoveryConflict'))
    return false
  }
  if (
    isNew.value ||
    isLoading.value ||
    !problem.value ||
    !canManage.value ||
    isRetracted.value
  )
    return false
  if (configUploads.value) {
    if (strict) throw new Error(t('problemEditor.errors.validation'))
    return false
  }
  return true
}

coordinator.register((strict) => {
  if (!canAutoCapture(strict)) return null
  const changes = buildStatementChanges(false)
  if (!changes) return null
  const requestedDefault = branchForms.value.find(
    (item) => item.id === requestedDefaultBranchId.value,
  )
  if (requestedDefault && branchForms.value[0]?.id === requestedDefault.id) {
    changes.defaultBranch = requestedDefault.branch
    changes.branches = normalizedBranches.value
  } else requestedDefaultBranchId.value = ''
  const captured = JSON.parse(JSON.stringify(changes)) as Pick<
    EditorChanges,
    'branches' | 'defaultBranch'
  >
  return {
    changes,
    reconcile: (snapshot) =>
      sameJson(
        captured.branches,
        serializeBranches(buildBranchDrafts(snapshot.currentRevision.branches)),
      ),
    accept: (ack) => {
      const current = problem.value
      if (!current) return
      if (captured.branches !== undefined)
        current.currentRevision.branches = captured.branches
      if (
        requestedDefaultBranchId.value &&
        branchForms.value.find((item) => item.id === requestedDefaultBranchId.value)
          ?.branch === captured.defaultBranch
      )
        requestedDefaultBranchId.value = ''
      applyAcceptedHeader(current, ack)
    },
  }
})

coordinator.register((strict) => {
  if (!canAutoCapture(strict)) return null
  const changes = buildConfigChanges()
  if (!changes) return null
  const captured = JSON.parse(JSON.stringify(changes)) as Omit<
    EditorChanges,
    'branches' | 'testdata'
  >
  return {
    changes,
    reconcile: (snapshot) => {
      const rev = snapshot.currentRevision
      if (
        captured.typeCode !== undefined &&
        captured.typeCode !== rev.typeCode
      )
        return false
      if (
        captured.timeLimitMs !== undefined &&
        captured.timeLimitMs !== rev.timeLimitMs
      )
        return false
      if (
        captured.memoryLimitKb !== undefined &&
        captured.memoryLimitKb !== rev.memoryLimitKb
      )
        return false
      if (
        captured.typeConfig !== undefined &&
        !sameJson(captured.typeConfig, rev.typeConfig ?? {})
      )
        return false
      if (captured.metadata) {
        if (
          captured.metadata.tags !== undefined &&
          !sameJson(captured.metadata.tags, snapshot.tags ?? [])
        )
          return false
        if (
          captured.metadata.difficulty !== undefined &&
          captured.metadata.difficulty !== (snapshot.difficulty ?? 0)
        )
          return false
        if (
          captured.metadata.languages !== undefined &&
          !sameJson(captured.metadata.languages, snapshot.languages ?? [])
        )
          return false
      }
      return true
    },
    accept: (ack) => {
      const current = problem.value
      if (!current) return
      for (const key of [
        'typeCode',
        'typeConfig',
        'timeLimitMs',
        'memoryLimitKb',
      ] as const) {
        if (captured[key] !== undefined)
          Object.assign(current.currentRevision, { [key]: captured[key] })
      }
      if (captured.typeConfig)
        acknowledgedJudgeConfig.value = captured.typeConfig as JudgeConfig
      if (captured.metadata) {
        if (captured.metadata.tags) current.tags = captured.metadata.tags
        if (captured.metadata.languages)
          current.languages = captured.metadata.languages
        if (captured.metadata.difficulty !== undefined)
          current.difficulty = captured.metadata.difficulty
      }
      applyAcceptedHeader(current, ack)
    },
  }
})

let syncingRemoteDepth = 0
function applyRemoteSnapshot(snapshot: ProblemEditorSnapshot) {
  const current = problem.value
  if (!current || isNew.value || isLoading.value || current.slug !== snapshot.slug)
    return
  const rev = snapshot.currentRevision
  const remoteVersions = snapshot.sectionVersions ?? {
    statement: rev.revisionNo,
    config: rev.revisionNo,
    testdata: rev.revisionNo,
    acl: rev.revisionNo,
  }
  syncingRemoteDepth += 1
  try {
    current.currentRevisionId = snapshot.currentRevisionId
    current.publishedRevisionId = snapshot.publishedRevisionId
    current.updatedAt = snapshot.updatedAt
    current.currentRevision.id = rev.id
    current.currentRevision.revisionNo = rev.revisionNo
    current.currentRevision.state = rev.state
    current.currentRevision.publishedAt = rev.publishedAt

    const localStatement =
      coordinator.sectionVersions.value.statement ?? coordinator.version.value
    if (
      (remoteVersions.statement ?? 0) > localStatement &&
      !statementDirty.value
    ) {
      current.currentRevision.branches = rev.branches
      const nextForms = buildBranchDrafts(rev.branches)
      for (const draft of nextForms) {
        const previous = branchForms.value.find(
          (item) => item.branch === draft.branch,
        )
        if (previous) draft.id = previous.id
        if (previous && previous.mode === draft.mode)
          reconcileContent(activeDraft(previous), draft.drafts[draft.mode]!)
      }
      branchForms.value = nextForms
      if (!nextForms.some((item) => item.id === selectedBranchId.value))
        selectedBranchId.value =
          nextForms.find((item) => item.branch === selectedForm.value?.branch)
            ?.id ??
          nextForms[0]?.id ??
          ''
      coordinator.acceptSectionVersion('statement', remoteVersions.statement!)
    }

    const localConfig =
      coordinator.sectionVersions.value.config ?? coordinator.version.value
    if ((remoteVersions.config ?? 0) > localConfig && !configDirty.value) {
      acknowledgedJudgeConfig.value = null
      current.currentRevision.typeCode = rev.typeCode
      current.currentRevision.typeConfig = rev.typeConfig
      current.currentRevision.timeLimitMs = rev.timeLimitMs
      current.currentRevision.memoryLimitKb = rev.memoryLimitKb
      current.tags = snapshot.tags
      current.difficulty = snapshot.difficulty
      current.languages = snapshot.languages
      typeCode.value = rev.typeCode
      timeLimitMs.value = rev.timeLimitMs
      memoryLimitKb.value = rev.memoryLimitKb
      tagDraft.value = [...(snapshot.tags ?? [])]
      difficulty.value = snapshot.difficulty ?? 0
      languageDraft.value = (snapshot.languages ?? []).map((item) => ({
        ...item,
      }))
      configDrafts.value = {
        [rev.typeCode]: {
          ...defaultJudgeConfig(rev.typeCode),
          ...JSON.parse(JSON.stringify(rev.typeConfig ?? {})),
        },
      }
      coordinator.acceptSectionVersion('config', remoteVersions.config!)
    }

    const localTestdata =
      coordinator.sectionVersions.value.testdata ?? coordinator.version.value
    if ((remoteVersions.testdata ?? 0) > localTestdata) {
      current.currentRevision.testdataRevisionId = rev.testdataRevisionId
      current.currentRevision.fileManifestId = rev.fileManifestId
      if (!testdataPanel.value) {
        coordinator.acceptSectionVersion('testdata', remoteVersions.testdata!)
      }
    }

    const localAcl =
      coordinator.sectionVersions.value.acl ?? coordinator.version.value
    if ((remoteVersions.acl ?? 0) > localAcl) {
      if (current.ownerId !== snapshot.ownerId) {
        current.ownerId = snapshot.ownerId
        current.permissions = snapshot.permissions
        aclRefreshKey.value++
      }
      coordinator.acceptSectionVersion('acl', remoteVersions.acl!)
    }

    current.sectionVersions = {
      ...(current.sectionVersions ?? {}),
      ...coordinator.sectionVersions.value,
    }
    if (!statementDirty.value && !configDirty.value) {
      resetDraftBaseline()
    }
  } finally {
    void nextTick(() => {
      syncingRemoteDepth = Math.max(0, syncingRemoteDepth - 1)
    })
  }
}

const unregisterRemoteSync = coordinator.registerSync(applyRemoteSnapshot)
function acknowledgePublication(
  ack: import('../features/problem/editor-session').EditorAcknowledgement,
) {
  if (!problem.value) return
  problem.value.currentRevisionId = ack.revisionId
  Object.assign(problem.value.currentRevision, {
    id: ack.revisionId,
    revisionNo: ack.version,
    state: 'active',
    publishedAt: ack.updatedAt,
  })
  problem.value.sectionVersions = {
    ...(problem.value.sectionVersions ?? {}),
    ...(ack.sectionVersions ?? {}),
  }
}

/**
 * 统一保存：题面/配置/元数据，以及显式发布时的测试数据发布。
 * publish=false 只落草稿修订；publish=true 追加发布（题目 + 测试数据）。
 */
async function save(reason: string, publish: boolean) {
  if (configUploads.value || isSaving.value) return
  if (slug.value && uploadQueue.hasPendingForProblem(slug.value)) {
    errorMessage.value = t('uploadQueue.waitUpload')
    return
  }
  errorMessage.value = ''
  successMessage.value = ''
  // 权限前置：身份已知且明确无权时直接提示（而不是被表单校验误导）；
  // 身份未加载完成时照常提交，由后端 403 兜底。
  if (!isNew.value && auth.user && !canManage.value) {
    errorMessage.value = t('problemEditor.errors.forbidden')
    return
  }
  if (isNew.value && !banksLoaded.value) {
    errorMessage.value =
      referenceError.value || t('problemEditor.errors.bankCatalogUnavailable')
    return
  }
  if (
    isNew.value &&
    !selectableBanks.value.some((bank) => bank.id === bankId.value)
  ) {
    errorMessage.value = t('problemEditor.errors.bankUnavailable')
    return
  }
  try {
    validateLocaleForms()
  } catch (error) {
    errorMessage.value =
      error instanceof Error
        ? error.message
        : t('problemEditor.errors.validation')
    return
  }

  isSaving.value = true
  try {
    if (isNew.value) {
      const creationDraftKey = draftKey.value
      // Validate the slug and loaded local bank before creating the problem.
      const slugIssue = validateSlug(slugValue.value)
      if (slugIssue) throw new Error(slugIssue)
      const config = parseTypeConfig()
      const created = await problemApi.create({
        slug: slugValue.value.trim(),
        bankId: bankId.value,
        // 归属域随创建上下文：主题库→根域（省略走后端默认），团队页→团队域，
        // 个人页→个人域。body 字段为严格 UUID，根域哨兵 `0` 不能直接发送。
        grants:
          isTeamWorkspace.value && teamId.value
            ? [
                {
                  subjectKind: 'team',
                  subjectId: teamId.value,
                  permission: 'edit',
                  effect: 'allow',
                  reason: reason.trim() || draftReason(),
                },
              ]
            : [],
        // 公开性由归属域推导（全域=public、团队=域内 private、个人=private），
        // 创建者不可选择；跨域公开只能由管理员映像（expose）。
        branches: normalizedBranches.value,
        typeCode: typeCode.value,
        typeConfig: Object.keys(config).length > 0 ? config : undefined,
        timeLimitMs: Number(timeLimitMs.value),
        memoryLimitKb: Number(memoryLimitKb.value),
        tags: tagDraft.value,
        difficulty: difficulty.value,
        languages: languageDraft.value,
        reason: reason.trim() || publishReason(),
      })
      // 创建已成功，即使后续发布失败也不能再恢复成另一道新题。
      clearDraftStash(creationDraftKey)
      restoredDraftAt.value = null
      applyProblem(created)
      await router.push(workspacePath(`/problems/${created.slug}/edit`))
      if (publish) {
        const ack = await coordinator.publish(reason.trim() || publishReason())
        acknowledgePublication(ack)
      }
      return
    }

    if (publish)
      acknowledgePublication(
        await coordinator.publish(reason.trim() || publishReason()),
      )
    else await coordinator.flush(reason.trim() || draftReason())
    if (!revisionDirty.value && !metaChanged()) clearDraftStash()
    successMessage.value = t(
      publish ? 'problemEditor.savedPublished' : 'problemEditor.draftSaved',
    )
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(
      error,
      t('problemEditor.errors.saveFailed'),
    )
  } finally {
    isSaving.value = false
  }
}

function restoreReason(revision: SectionRevision) {
  return t('problemEditor.reasons.restore', {
    revisionNo: revision.version,
  })
}

function applyProblemSnapshotRevision(
  snapshot: Awaited<ReturnType<typeof problemApi.editor>>,
  ack: { sectionVersions?: Partial<Record<ProblemHistorySection, number>> },
) {
  if (!problem.value) return
  const current = problem.value
  current.sectionVersions = {
    ...(current.sectionVersions ?? {}),
    ...(snapshot.sectionVersions ?? ack.sectionVersions ?? {}),
  }
  current.currentRevisionId = snapshot.currentRevisionId
  current.currentRevision.id = snapshot.currentRevision.id
  current.currentRevision.revisionNo = snapshot.currentRevision.revisionNo
  coordinator.reset(
    snapshot.slug,
    snapshot.currentRevision.revisionNo,
    snapshot.sectionVersions,
  )
}

async function restoreRevision(
  section: ProblemHistorySection,
  revision: SectionRevision,
  reason: string,
) {
  restoringRevisionId.value = revision.id
  await coordinator.idle()
  errorMessage.value = ''
  successMessage.value = ''
  try {
    const expected =
      coordinator.sectionVersions.value[section] ??
      problem.value?.sectionVersions?.[section] ??
      revision.version
    const ack = await coordinator.restoreSection(
      section,
      revision.id,
      expected,
      reason.trim() || restoreReason(revision),
    )
    const snapshot = await problemApi.editor(slug.value)
    if (problem.value) {
      const current = problem.value
      applyProblemSnapshotRevision(snapshot, ack)
      if (section === 'statement') {
        current.currentRevision.branches = snapshot.currentRevision.branches
        const forms = buildBranchDrafts(snapshot.currentRevision.branches)
        branchForms.value = forms
        selectedBranchId.value = forms[0]?.id ?? ''
      } else if (section === 'config') {
        for (const key of [
          'typeCode',
          'typeConfig',
          'timeLimitMs',
          'memoryLimitKb',
        ] as const)
          Object.assign(current.currentRevision, {
            [key]: snapshot.currentRevision[key],
          })
        current.tags = snapshot.tags
        current.difficulty = snapshot.difficulty
        current.languages = snapshot.languages
        typeCode.value = snapshot.currentRevision.typeCode
        configDrafts.value = {
          [typeCode.value]: {
            ...defaultJudgeConfig(typeCode.value),
            ...snapshot.currentRevision.typeConfig,
          },
        }
        timeLimitMs.value = snapshot.currentRevision.timeLimitMs
        memoryLimitKb.value = snapshot.currentRevision.memoryLimitKb
        tagDraft.value = [...(snapshot.tags ?? [])]
        difficulty.value = snapshot.difficulty ?? 0
        languageDraft.value = (snapshot.languages ?? []).map((item) => ({
          ...item,
        }))
      } else if (section === 'testdata') {
        current.currentRevision.testdataRevisionId =
          snapshot.currentRevision.testdataRevisionId
        current.currentRevision.fileManifestId =
          snapshot.currentRevision.fileManifestId
        testdataPanel.value?.reload()
      } else {
        aclRefreshKey.value++
      }
    }
    successMessage.value = t('problemEditor.revisionRestored')
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(
      error,
      t('problemEditor.errors.restoreFailed'),
    )
  } finally {
    restoringRevisionId.value = ''
  }
}

async function restoreTestdataFiles(
  revision: SectionRevision,
  options: {
    paths: string[]
    source: 'before' | 'after'
    replace: boolean
    reason: string
  },
) {
  restoringRevisionId.value = revision.id
  await coordinator.idle()
  errorMessage.value = ''
  successMessage.value = ''
  try {
    const expected =
      coordinator.sectionVersions.value.testdata ??
      problem.value?.sectionVersions?.testdata ??
      revision.version
    const ack = await coordinator.restoreSection(
      'testdata',
      revision.id,
      expected,
      options.reason.trim() || t('fileHistory.selectedRestoreReason'),
      {
        paths: options.paths,
        source: options.source,
        replace: options.replace,
      },
    )
    const snapshot = await problemApi.editor(slug.value)
    applyProblemSnapshotRevision(snapshot, ack)
    if (problem.value) {
      problem.value.currentRevision.testdataRevisionId =
        snapshot.currentRevision.testdataRevisionId
      problem.value.currentRevision.fileManifestId =
        snapshot.currentRevision.fileManifestId
    }
    testdataPanel.value?.refreshFiles()
  } finally {
    restoringRevisionId.value = ''
  }
}

/* ---------------- 题目管理（原详情页侧栏动作收拢至此） ---------------- */

const isPlatformAdmin = computed(() => auth.user?.role === 'admin')
const canManageAllProblems = computed(
  () =>
    isPlatformAdmin.value ||
    (auth.user?.role === 'moderator' &&
      hasSitePermission(
        auth.user.siteAllowPermissions,
        auth.user.siteDenyPermissions,
        'problem.manage_all',
      )),
)
const isRetracted = computed(
  () =>
    problem.value?.currentRevision.state === 'retracted' ||
    Boolean(problem.value?.deletedAt),
)
const isRejudging = ref(false)
const rejudgeDialog = ref<InstanceType<typeof ConfirmDialog> | null>(null)
async function rejudgeAll() {
  if (isRejudging.value || !canManageAllProblems.value) return
  isRejudging.value = true
  try {
    const result = await submissionApi.rejudgeProblem(
      slug.value,
      t('problemEditor.rejudgeReason'),
    )
    successMessage.value = t('problemEditor.rejudgeQueued', {
      count: result.queued,
    })
  } catch (error) {
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    isRejudging.value = false
  }
}
const deleteDialog = ref<InstanceType<typeof ConfirmDialog> | null>(null)
const deletionComplete = ref(false)
const deleteConfirmMessage = computed(() =>
  t('problem.deleteConfirmMessage', {
    title: selectedForm.value?.title || problem.value?.slug || '',
  }),
)

async function prepareSlugChange() {
  if (!problem.value || configUploads.value > 0 || isSaving.value) return false
  if (testdataPanel.value && !(await testdataPanel.value.leave())) return false
  try {
    await coordinator.flush(draftReason())
    return true
  } catch (error) {
    errorMessage.value = getApiErrorMessage(error)
    return false
  }
}

async function applySlugChange(result: {
  id: string
  previousSlug: string
  slug: string
}) {
  if (slug.value !== result.previousSlug) return
  const target = {
    path: workspacePath(`/problems/${result.slug}/edit`),
    query: { ...route.query },
    hash: route.hash,
  }
  await router.replace(target)
  if (slug.value !== result.slug) return
  notify(t('problemEditor.manage.slugChanged'), 'success')
}

function askDelete(event: MouseEvent) {
  deleteDialog.value?.show(event)
}

/** 删除（回收站）：确认后 retract，修订历史完整保留。 */
async function retractProblem(reason: string) {
  isSaving.value = true
  errorMessage.value = ''
  try {
    await coordinator.idle()
    await problemApi.retract(slug.value, {
      reason: reason.trim() || t('problemEditor.reasons.autoRetract'),
    })
    deletionComplete.value = true
    notify(t('problem.deleted'), 'success')
    await router.push(workspacePath('/problems'))
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    isSaving.value = false
  }
}

function formatDateTime(value: string | null) {
  return value
    ? new Intl.DateTimeFormat(locale.value, {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(new Date(value))
    : '—'
}

// ── 测试数据选项卡的离开守卫：由面板暴露的 leave() 负责落盘/阻止 ──
const testdataPanel = ref<InstanceType<typeof TestdataWorkspacePanel> | null>(
  null,
)
async function leaveEditor() {
  if (deletionComplete.value) return true
  if (configUploads.value > 0) return false
  if (isNew.value) {
    autosaveTick()
    return true
  }
  if (testdataPanel.value && !(await testdataPanel.value.leave())) return false
  try {
    await coordinator.flush(draftReason())
    return true
  } catch (error) {
    errorMessage.value = getApiErrorMessage(error)
    return false
  }
}
onBeforeRouteLeave(leaveEditor)
onBeforeRouteUpdate(
  async (to) => to.params.slug === route.params.slug || (await leaveEditor()),
)

function syncOnWindowActive() {
  if (
    isNew.value ||
    isLoading.value ||
    isSaving.value ||
    document.visibilityState === 'hidden'
  )
    return
  void coordinator.sync(false).catch(() => undefined)
}

watch(
  () => JSON.stringify(serializeDraftState()),
  (snapshot) => {
    if (isLoading.value || syncingRemoteDepth > 0 || snapshot === draftBaseline)
      return
    coordinator.schedule()
  },
  { flush: 'post' },
)
watch(slug, () => {
  if (!isNew.value) void load()
})
onMounted(() => {
  void load()
  draftTimer = window.setInterval(autosaveTick, DRAFT_INTERVAL_MS)
  window.addEventListener('focus', syncOnWindowActive)
  document.addEventListener('visibilitychange', syncOnWindowActive)
})
onBeforeUnmount(() => {
  editorSession++
  window.clearInterval(draftTimer)
  window.removeEventListener('focus', syncOnWindowActive)
  document.removeEventListener('visibilitychange', syncOnWindowActive)
  unregisterRemoteSync()
  coordinator.dispose()
})
</script>

<template>
  <section class="page problem-editor-page">
    <a class="back-link" href="javascript:void(0)" @click.prevent="goBack">
      ← {{ isNew ? $t('problem.list') : $t('problem.detail') }}
    </a>

    <div class="page-heading editor-heading">
      <div class="editor-heading-title">
        <h1>
          {{ isNew ? $t('personalProblem.new') : $t('personalProblem.edit') }}
        </h1>
      </div>
      <p class="muted editor-status">
        <template v-if="isSaving"> {{ $t('common.saving') }} </template>
        <template
          v-else-if="revisionDirty || metaChanged() || testdataPanel?.dirty"
        >
          {{ $t('problemEditor.status.unsaved') }}
        </template>
      </p>
      <div class="heading-actions editor-save-actions">
        <div
          v-if="!isNew && (canManage || isPlatformAdmin)"
          class="editor-manage-actions"
          role="group"
          :aria-label="$t('problemEditor.manage.title')"
        >
          <template v-if="canManage">
            <button
              v-if="!isRetracted"
              type="button"
              class="secondary editor-action"
              :disabled="isLoading || isSaving || !problem?.currentRevision?.id"
              @click="forkDialog?.open()"
            >
              {{ $t('fork.problem') }}
            </button>
            <button
              v-if="!isRetracted"
              type="button"
              class="danger editor-action editor-action--danger"
              :disabled="isLoading || isSaving"
              @click="askDelete($event)"
            >
              {{ $t('problemEditor.manage.delete') }}
            </button>
          </template>
          <button
            v-if="canManageAllProblems"
            type="button"
            class="secondary editor-action"
            :disabled="isLoading || isRejudging || isSaving"
            @click="rejudgeDialog?.show($event)"
          >
            {{
              $t(
                isRejudging
                  ? 'problemEditor.rejudgingAll'
                  : 'problemEditor.rejudgeAll',
              )
            }}
          </button>
        </div>
        <button
          type="button"
          class="secondary editor-action editor-action--neutral"
          :disabled="isLoading || isSaving || configUploads > 0 || isNew"
          :title="isNew ? $t('problemEditor.status.createFirst') : ''"
          @click="historyOpen = !historyOpen"
        >
          {{ $t('problemEditor.historyToggle') }}
        </button>
        <ReasonAction
          :action-label="$t('problemEditor.saveDraft')"
          :auto-reason="draftReason()"
          button-class="secondary editor-action"
          :disabled="isLoading || isSaving || configUploads > 0"
          @run="(reason: string) => save(reason, false)"
        />
        <ReasonAction
          :action-label="$t('problemEditor.savePublish')"
          :auto-reason="publishReason()"
          button-class="primary editor-action editor-action--publish"
          :disabled="isLoading || isSaving || configUploads > 0"
          @run="(reason: string) => save(reason, true)"
        />
      </div>
    </div>

    <p v-if="coordinator.failed.value" class="error-text" role="alert">
      {{ t('problemScope.saveFailed') }}
      <button type="button" @click="save(draftReason(), false)">
        {{ t('common.retry') }}
      </button>
    </p>
    <p v-if="localRecoveryConflict" role="alert">
      {{ t('problemScope.recoveryConflict') }}
      <button type="button" @click="useRecoveredDraft">
        {{ t('problemScope.useLocal') }}
      </button>
    </p>
    <div v-if="restoredDraftAt" class="card draft-restored" role="status">
      <span>
        {{
          $t('problemEditor.draft.restored', {
            time: formatDateTime(new Date(restoredDraftAt).toISOString()),
          })
        }}
      </span>
      <button type="button" class="secondary" @click="discardDraft">
        {{ $t('problemEditor.draft.discard') }}
      </button>
    </div>

    <template v-if="isLoading" />
    <div
      v-else-if="initialLoadFailed"
      class="card status-card editor-load-error"
    >
      <button type="button" class="secondary" @click="load">
        {{ $t('common.retry') }}
      </button>
    </div>
    <template v-else>
      <div class="editor-workspace">
        <div
          v-if="!isNew"
          class="editor-tabs"
          role="tablist"
          :aria-label="$t('problemEditor.editorTabs.label')"
        >
          <button
            type="button"
            role="tab"
            :aria-selected="editorPanel === 'statement'"
            :class="{ active: editorPanel === 'statement' }"
            @click="editorPanel = 'statement'"
          >
            {{ $t('problemEditor.editorTabs.statement') }}
          </button>
          <button
            type="button"
            role="tab"
            :aria-selected="editorPanel === 'config'"
            :class="{ active: editorPanel === 'config' }"
            @click="editorPanel = 'config'"
          >
            {{ $t('problemEditor.editorTabs.config') }}
          </button>
          <button
            v-if="!isNew"
            type="button"
            role="tab"
            :aria-selected="editorPanel === 'testdata'"
            :class="{ active: editorPanel === 'testdata' }"
            @click="editorPanel = 'testdata'"
          >
            {{ $t('problemEditor.editorTabs.testdata') }}
          </button>
          <button
            v-if="!isNew && canAssignGrants"
            type="button"
            role="tab"
            :aria-selected="editorPanel === 'grants'"
            :class="{ active: editorPanel === 'grants' }"
            @click="editorPanel = 'grants'"
          >
            {{ $t('problemEditor.editorTabs.grants') }}
          </button>
        </div>

        <div class="editor-panel">
          <div
            v-if="
              (editorPanel === 'config' || isNew) &&
              !referencesLoading &&
              referenceError
            "
            class="status-card"
            role="status"
          >
            {{ referenceError }}
            <button
              type="button"
              class="secondary"
              @click="loadReferenceData()"
            >
              {{ $t('common.retry') }}
            </button>
          </div>
          <form
            v-if="editorPanel === 'config'"
            class="card form-grid problem-config-form"
            @submit.prevent="save(draftReason(), false)"
          >
            <div class="span-2 problem-config-grid">
              <div class="form-grid problem-config-fields">
                <div class="slug-field">
                  <label for="problem-config-slug">
                    {{ $t('problemEditor.fields.slug') }}
                  </label>
                  <div class="slug-input-row">
                    <input
                      id="problem-config-slug"
                      v-model="slugValue"
                      :disabled="!isNew"
                      required
                      pattern="[a-z0-9][a-z0-9_\-]+"
                      minlength="2"
                      maxlength="128"
                    />
                    <button
                      v-if="!isNew && !isRetracted && canAssignGrants"
                      type="button"
                      class="secondary slug-change-button"
                      :disabled="isLoading || isSaving || configUploads > 0"
                      @click="slugDialog?.open()"
                    >
                      {{ $t('problemEditor.manage.changeSlug') }}
                    </button>
                  </div>
                </div>
                <label>
                  {{ $t('problemEditor.fields.bank') }}
                  <select v-model="bankId" :disabled="!isNew">
                    <option
                      v-for="bank in selectableBanks"
                      :key="bank.id"
                      :value="bank.id"
                    >
                      {{ bank.displayName }}
                    </option>
                  </select>
                </label>
                <label>
                  {{ $t('problemEditor.fields.type') }}
                  <select v-model="typeCode">
                    <option
                      v-for="type in types"
                      :key="type.code"
                      :value="type.code"
                    >
                      {{ type.displayName }}
                    </option>
                  </select>
                </label>
                <label>
                  {{ $t('problemEditor.fields.difficulty') }}
                  <input
                    v-model.number="difficulty"
                    type="number"
                    min="0"
                    step="1"
                  />
                </label>
              </div>
              <div
                v-if="typeCode === 'traditional'"
                class="fileio-inline-row"
              >
                <label class="checkbox-label fileio-toggle">
                  <input v-model="fileIOEnabled" type="checkbox" />
                  <span>{{ $t('judgeConfig.fileIO') }}</span>
                </label>
                <input
                  v-model="fileIOInput"
                  type="text"
                  class="fileio-input"
                  :disabled="!fileIOEnabled"
                  :placeholder="$t('judgeConfig.fileIOInputPlaceholder')"
                  :aria-label="$t('judgeConfig.fileIOInput')"
                  maxlength="128"
                />
                <input
                  v-model="fileIOOutput"
                  type="text"
                  class="fileio-input"
                  :disabled="!fileIOEnabled"
                  :placeholder="$t('judgeConfig.fileIOOutputPlaceholder')"
                  :aria-label="$t('judgeConfig.fileIOOutput')"
                  maxlength="128"
                />
              </div>
            </div>
            <div class="editor-field span-2">
              <span class="field-label">{{
                $t('problemEditor.fields.tags')
              }}</span>
              <TagInput v-model="tagDraft" />
              <p class="muted field-hint">
                {{ $t('tag.hint') }}
              </p>
            </div>
            <details class="editor-field span-2 language-settings">
              <summary class="field-label">
                {{ $t('problemEditor.fields.languages') }}
                <span class="muted">{{
                  $t('workspaceUpdates.selectedLanguages', {
                    count: languageDraft.length,
                  })
                }}</span>
              </summary>
              <LanguageManager
                v-model="languageDraft"
                :catalog="languageCatalog"
              />
              <p class="muted field-hint">
                {{ $t('problemEditor.languagesHint') }}
              </p>
            </details>
            <div class="span-2">
              <JudgeConfigEditor
                :key="typeCode"
                v-model="typeConfig"
                :type="typeCode"
                :slug="isNew ? undefined : slug"
                @busy="configBusy"
              />
            </div>
          </form>

          <TestdataWorkspacePanel
            v-if="testdataVisited && !isNew"
            v-show="editorPanel === 'testdata'"
            ref="testdataPanel"
            :slug="slug"
            :problem-limits="{
              timeLimitMs: timeLimitMs,
              memoryLimitKb: memoryLimitKb,
            }"
            :problem-type="typeCode"
            @problem-limits-changed="
              (v) => {
                timeLimitMs = v.timeLimitMs
                memoryLimitKb = v.memoryLimitKb
              }
            "
            @set-judge-asset="applyJudgeAsset"
          />

          <ProblemGrantsPanel
            :key="aclRefreshKey"
            v-if="editorPanel === 'grants' && canAssignGrants"
            :slug="slug"
            :owner-id="problem?.ownerId ?? ''"
            :problem-id="problem?.id"
            @acl-synced="applyACLHead"
            @updated="coordinator.broadcastChange(['acl'])"
          />

          <template v-if="editorPanel === 'statement'">
            <!-- New problems collect the slug, bank, and statement here. -->
            <div v-if="isNew" class="new-problem-fields">
              <label class="new-problem-slug">
                {{ $t('problemEditor.fields.slug') }}
                <input
                  v-model="slugValue"
                  pattern="[a-z0-9][a-z0-9_\-]+"
                  maxlength="64"
                  required
                />
              </label>
              <label>
                {{ $t('problemEditor.fields.bank') }}
                <select v-model="bankId" :disabled="referencesLoading">
                  <option v-if="!selectableBanks.length" value="" disabled>
                    {{ $t('problemEditor.fields.noEnabledBanks') }}
                  </option>
                  <option
                    v-for="bank in selectableBanks"
                    :key="bank.id"
                    :value="bank.id"
                  >
                    {{ bank.displayName }}
                  </option>
                </select>
              </label>
            </div>
            <div class="tabs language-tabs">
              <div
                v-for="form in branchForms"
                :key="form.id"
                class="branch-tab"
                :class="{
                  active: selectedForm?.id === form.id,
                  editing: renamingId === form.id,
                  'has-title-error': !form.title.trim(),
                }"
                @click="selectedBranchId = form.id"
                @dblclick.prevent="startRename(form)"
              >
                <template v-if="renamingId === form.id">
                  <input
                    ref="renameInputs"
                    v-model="renameDraft"
                    class="branch-rename-input"
                    maxlength="64"
                    @keydown.enter.prevent="commitRename"
                    @keydown.esc.prevent="cancelRename"
                    @blur="commitRename"
                    @click.stop
                  />
                </template>
                <template v-else>
                  <span
                    class="branch-tab-name"
                    :title="$t('problemEditor.renameHint')"
                    >{{ form.branch }}</span
                  >
                  <span v-if="form.language" class="branch-tab-lang">{{
                    form.language
                  }}</span>
                  <span
                    v-if="branchForms[0]?.id === form.id"
                    class="branch-tab-default"
                    :aria-label="$t('problemEditor.defaultBranch')"
                    :title="$t('problemEditor.defaultBranch')"
                  >
                    {{ $t('problemEditor.defaultBranch') }}
                  </span>
                  <span
                    class="branch-tab-close"
                    :title="$t('problemEditor.removeBranch')"
                    @click.stop="removeBranch(form)"
                    >×</span
                  >
                </template>
              </div>
              <button
                type="button"
                class="branch-add"
                :title="$t('problemEditor.addBranch')"
                @click="addBranch"
              >
                +
              </button>
            </div>

            <section v-if="selectedForm" class="card locale-editor">
              <div
                class="statement-title"
                :class="{ 'has-title-error': !selectedForm.title.trim() }"
              >
                <input
                  ref="titleInput"
                  v-model="selectedForm.title"
                  class="statement-title-input"
                  maxlength="255"
                  :aria-label="$t('problemEditor.fields.title')"
                  :placeholder="$t('problemEditor.fields.titlePlaceholder')"
                  :aria-invalid="!selectedForm.title.trim()"
                  :aria-describedby="
                    !selectedForm.title.trim()
                      ? 'statement-title-error'
                      : undefined
                  "
                  required
                />
              </div>
              <p
                v-if="!selectedForm.title.trim()"
                id="statement-title-error"
                class="title-error"
                role="alert"
              >
                {{ $t('statement.titleRequired') }}
              </p>
              <StatementEditor
                :key="selectedForm.id"
                v-model="branchForms[branchForms.indexOf(selectedForm)]"
                :slug="isNew ? undefined : slug"
              >
                <template #branch-language>
                  <select
                    v-model="selectedForm.language"
                    class="branch-lang-select"
                    :aria-label="$t('problemEditor.branchLanguage')"
                  >
                    <option value="">
                      {{ $t('problemEditor.branchLanguageNone') }}
                    </option>
                    <option value="zh-CN">
                      {{ $t('locale.zhCN') }}
                    </option>
                    <option value="en-US">
                      {{ $t('locale.enUS') }}
                    </option>
                  </select>
                </template>
                <template #branch-actions>
                  <span class="branch-tools">
                    <IconButton
                      v-if="branchForms[0]?.id !== selectedForm.id"
                      icon="first"
                      :label="$t('problemEditor.setDefaultBranch')"
                      @click="setDefaultBranch(selectedForm)"
                    />
                    <IconButton
                      icon="previous"
                      :disabled="branchForms.indexOf(selectedForm) === 0"
                      :label="$t('problemEditor.moveBranchLeft')"
                      @click="moveBranch(selectedForm, -1)"
                    />
                    <IconButton
                      icon="next"
                      :disabled="
                        branchForms.indexOf(selectedForm) ===
                        branchForms.length - 1
                      "
                      :label="$t('problemEditor.moveBranchRight')"
                      @click="moveBranch(selectedForm, 1)"
                    />
                  </span>
                </template>
              </StatementEditor>
            </section>
          </template>
        </div>
      </div>

      <RevisionHistoryDrawer
        :open="historyOpen"
        :problem="problem"
        :slug="slug"
        :restoring-id="restoringRevisionId"
        :restore-files="restoreTestdataFiles"
        @restore="
          (
            section: ProblemHistorySection,
            revision: SectionRevision,
            reason: string,
          ) => restoreRevision(section, revision, reason)
        "
        @close="historyOpen = false"
      />
    </template>

    <ProblemForkDialog
      v-if="!isNew && problem"
      ref="forkDialog"
      :slug="problem.slug"
      :revision-id="problem.currentRevision.id"
      @forked="
        (nextSlug: string) =>
          void router.push(workspacePath(`/problems/${nextSlug}/edit`))
      "
    />
    <ProblemSlugDialog
      v-if="!isNew && problem && canAssignGrants && !isRetracted"
      ref="slugDialog"
      :slug="problem.slug"
      :problem-id="problem.id"
      :before-change="prepareSlugChange"
      @changed="applySlugChange"
    />
    <ConfirmDialog
      ref="rejudgeDialog"
      :title="$t('problemEditor.rejudgeAll')"
      :message="$t('problemEditor.rejudgeConfirm')"
      @confirm="rejudgeAll"
    />
    <!-- 删除确认：进入回收站；恢复通过平台管理员回收站操作完成。 -->
    <ConfirmDialog
      ref="deleteDialog"
      :title="$t('problem.deleteConfirmTitle')"
      :message="deleteConfirmMessage"
      :confirm-label="$t('problem.delete')"
      danger
      @confirm="retractProblem('')"
    />
  </section>
</template>

<style scoped>
.problem-editor-page {
  --title-error: light-dark(#b91c1c, #f87171);
  --editor-accent: light-dark(#0284c7, #38bdf8);
}
.editor-heading {
  flex-wrap: wrap;
  gap: 12px 20px;
  margin-bottom: 12px;
}
.editor-heading-title {
  flex: none;
}
.editor-heading h1 {
  margin: 4px 0 0;
  font-size: 1.6rem;
}
.editor-status {
  margin: 0;
  font-size: 0.82rem;
}
.editor-save-actions,
.editor-manage-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  max-width: 100%;
}
.editor-save-actions {
  justify-content: flex-end;
  margin-left: auto;
}
.editor-manage-actions {
  gap: 6px;
  padding-right: 10px;
  border-right: 1px solid var(--border);
}
.editor-save-actions :deep(.editor-action) {
  --action-color: light-dark(#0369a1, #7dd3fc);
  --action-background: color-mix(
    in srgb,
    var(--action-color) 10%,
    var(--surface)
  );
  --action-border: color-mix(in srgb, var(--action-color) 30%, var(--surface));
  --button-hover-overlay: #38bdf81a;
  min-height: 34px;
  padding: 7px 12px;
  border: 1px solid var(--action-border);
  color: var(--action-color);
  background: var(--action-background);
  font-size: 0.8125rem;
  font-weight: 600;
  line-height: 18px;
  white-space: nowrap;
}
.editor-save-actions :deep(.editor-action--danger) {
  --action-color: light-dark(#be123c, #fda4af);
  --button-hover-overlay: #f43f5e1a;
}
.editor-save-actions :deep(.editor-action--neutral) {
  --action-color: var(--text);
  --action-background: var(--surface);
  --action-border: var(--border);
}
.editor-save-actions :deep(.editor-action--publish) {
  --action-color: #fff;
  --action-background: light-dark(#0284c7, #0369a1);
  --action-border: var(--action-background);
  --button-hover-overlay: #ffffff24;
}
.editor-save-actions :deep(.reason-caret) {
  padding-inline: 6px;
  border-left: 0;
}
.editor-workspace {
  min-width: 0;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--surface);
}
.editor-tabs {
  display: flex;
  margin: 0;
  border-bottom: 1px solid var(--border);
  border-radius: 5px 5px 0 0;
  background: var(--surface);
  overflow-x: auto;
}
.editor-tabs button {
  flex: none;
  padding: 10px 18px;
  border: 0;
  border-bottom: 3px solid transparent;
  border-radius: 0;
  color: var(--text);
  background: transparent;
  font-size: 1rem;
  font-weight: 600;
  line-height: 1.5;
  white-space: nowrap;
  cursor: pointer;
  transition:
    color 0.15s ease,
    background-color 0.15s ease;
}
.editor-tabs button:hover {
  color: var(--editor-accent);
  background: color-mix(in srgb, var(--editor-accent) 6%, var(--surface));
}
.editor-tabs button.active {
  border-bottom-color: var(--editor-accent);
  color: var(--editor-accent);
  background: color-mix(in srgb, var(--editor-accent) 12%, var(--surface));
}
.editor-tabs button:focus-visible {
  outline: 2px solid var(--editor-accent);
  outline-offset: -4px;
}
.editor-panel {
  min-width: 0;
  padding: 16px;
}
.new-problem-fields {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(220px, 100%), 1fr));
  gap: 12px;
  margin-bottom: 16px;
}
.new-problem-fields label {
  display: grid;
  min-width: 0;
  gap: 4px;
  font-size: 0.875rem;
}
.new-problem-fields input,
.new-problem-fields select {
  min-width: 0;
  height: 36px;
  padding: 6px 8px;
  border: 1px solid var(--border);
  border-radius: 4px;
  background: var(--surface);
  color: inherit;
}
.editor-panel > .card {
  padding: 0;
  border: 0;
  border-radius: 0;
  box-shadow: none;
}
.problem-config-form,
.problem-config-fields {
  gap: 12px;
}
.problem-config-fields {
  grid-template-columns:
    minmax(min(260px, 100%), 1.6fr) repeat(3, minmax(min(140px, 100%), 1fr));
}
.problem-config-grid {
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
}
.slug-field {
  display: grid;
  gap: 4px;
  align-content: start;
  min-width: 0;
  font-size: 0.875rem;
}
.slug-input-row {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.slug-input-row input {
  flex: 1 1 auto;
  min-width: 0;
}
.slug-change-button {
  flex: none;
  height: 32px;
  padding: 0 10px;
  font-size: 0.8125rem;
  white-space: nowrap;
}
.fileio-inline-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px 12px;
  min-width: 0;
}
.problem-config-form .fileio-toggle {
  display: inline-flex;
  flex-direction: row;
  align-items: center;
  gap: 6px;
  margin: 0;
  white-space: nowrap;
  cursor: pointer;
}
.problem-config-form .fileio-toggle input[type='checkbox'] {
  margin: 0;
  accent-color: var(--editor-accent);
}
.problem-config-form .fileio-input {
  flex: 0 1 180px;
  min-width: 130px;
  width: 180px;
  height: 30px;
  padding: 4px 6px;
  border: 0;
  border-bottom: 1.5px solid var(--border);
  border-radius: 0;
  background: transparent;
}
.problem-config-form .fileio-input:focus {
  outline: none;
  border-bottom-color: var(--editor-accent);
}
.problem-config-form .fileio-input:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.problem-config-form label {
  gap: 4px;
  font-size: 0.875rem;
}
.problem-config-form input:not([type='checkbox']),
.problem-config-form select {
  height: 32px;
  padding: 6px 8px;
  border-radius: 4px;
  line-height: 18px;
}
.problem-config-form .editor-field {
  gap: 4px;
}
.problem-config-form .field-hint {
  margin: 0;
}
.problem-config-form .language-settings summary {
  padding: 4px 0;
}
.problem-config-form .language-settings[open] summary {
  margin-bottom: 8px;
}
.editor-panel > .language-tabs {
  margin: 0 0 16px;
}
.editor-panel :deep(.testdata-panel) {
  display: grid;
  gap: 16px;
}
@media (max-width: 800px) {
  .problem-config-fields {
    grid-template-columns: repeat(auto-fit, minmax(min(220px, 100%), 1fr));
  }
  .editor-save-actions {
    justify-content: flex-start;
    margin-left: 0;
  }
}
@media (max-width: 480px) {
  .problem-config-form .fileio-input {
    flex: 1 1 120px;
    width: auto;
  }
  .editor-manage-actions {
    padding-right: 0;
    border-right: 0;
  }
  .editor-tabs button {
    flex: 1 0 auto;
    padding: 12px;
    font-size: 0.875rem;
  }
  .editor-panel {
    padding: 12px;
  }
}
.domain-ownership-notice {
  font-size: 13px;
  padding: 10px 14px;
  border-radius: 8px;
  background: color-mix(in srgb, #4c6ef5 8%, transparent);
  border: 1px dashed color-mix(in srgb, #4c6ef5 35%, transparent);
}
.field-hint {
  font-size: 0.78rem;
}
.draft-restored {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 16px;
  border-left: 3px solid var(--primary);
}
.revision-preview-meta {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 8px 16px;
  margin: 0 0 16px;
}
.revision-preview-meta div {
  min-width: 0;
}
.revision-preview-meta dt {
  font-size: 12px;
  opacity: 0.65;
}
.revision-preview-meta dd {
  margin: 0;
  font-weight: 600;
  overflow-wrap: anywhere;
}
/* 分支页签：名称 + 语言徽标 + 快速删除；双击改名 */
.branch-tab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border: 1px solid var(--border);
  border-radius: var(--button-radius, 8px);
  cursor: pointer;
  color: var(--muted);
  font-weight: 600;
  font-size: 13px;
}
.branch-tab.active {
  border-color: var(--primary);
  background: var(--primary);
  color: white;
}
.branch-tab.has-title-error {
  border-color: var(--title-error);
  color: var(--title-error);
  background: color-mix(in srgb, var(--title-error) 12%, var(--surface));
}
.branch-tab-name {
  max-width: 180px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.branch-tab-lang {
  font-size: 10.5px;
  font-weight: 500;
  opacity: 0.75;
  border: 1px solid currentColor;
  border-radius: 999px;
  padding: 0 6px;
  line-height: 16px;
}
.branch-tab-default {
  flex: none;
  border: 1px solid currentColor;
  border-radius: 999px;
  padding: 0 5px;
  font-size: 10px;
  font-weight: 700;
  line-height: 16px;
  opacity: 0.85;
}
.branch-tab-close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  font-size: 12px;
  opacity: 0.6;
}
.branch-tab-close:hover {
  opacity: 1;
  background: rgba(0, 0, 0, 0.18);
}
.branch-tab.editing {
  border-color: var(--primary);
  background: var(--primary-soft, rgba(37, 99, 235, 0.1));
  color: inherit;
}
.branch-rename-input {
  width: 140px;
  padding: 2px 6px;
  font: inherit;
  color: inherit;
  background: var(--surface, #fff);
  border: 1px solid var(--primary);
  border-radius: 6px;
  outline: none;
}
.branch-lang-select {
  width: auto;
}
.statement-title {
  margin-bottom: 16px;
  padding-bottom: 12px;
  border-bottom: 2px solid var(--border);
}
.statement-title:focus-within {
  border-bottom-color: var(--primary);
}
.statement-title.has-title-error {
  border-bottom-color: var(--title-error);
  background: color-mix(in srgb, var(--title-error) 8%, transparent);
}
.title-error {
  color: var(--title-error);
  margin: -8px 0 16px;
  font-size: 0.875rem;
}
.statement-title-input {
  width: 100%;
  padding: 2px 0;
  border: none;
  border-radius: 0;
  background: transparent;
  font-size: 1.5rem;
  font-weight: 700;
}
.statement-title-input:focus {
  outline: none;
}
.branch-tools {
  display: inline-flex;
  gap: 8px;
}
</style>
