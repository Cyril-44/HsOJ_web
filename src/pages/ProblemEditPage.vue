<script setup lang="ts">
import {
  notify,
  useNotificationMessage,
} from '../shared/notifications/notifications'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  onBeforeRouteLeave,
  onBeforeRouteUpdate,
  useRoute,
  useRouter,
} from 'vue-router'
import { useI18n } from 'vue-i18n'
import { problemApi } from '../features/problem/api'
import { submissionApi } from '../features/submission/api'
import type {
  LanguageCatalogEntry,
  LocalizedContent,
  ProblemBank,
  ProblemEditorSnapshot,
  ProblemDifficulty,
  ProblemLanguage,
  ProblemRevision,
  ProblemType,
  ProblemUpdateRequest,
  TestCaseType,
} from '../features/problem/types'
import LanguageManager from '../features/problem/components/LanguageManager.vue'
import TestdataWorkspacePanel from '../features/problem/components/TestdataWorkspacePanel.vue'
import ProblemGrantsPanel from '../features/problem/components/ProblemGrantsPanel.vue'
import { DEFAULT_PROBLEM_LANGUAGES } from '../features/problem/problem-languages'
import {
  testdataWorkspaceApi,
  workspaceFromSnapshot,
  workspacePayload,
} from '../features/problem/testdata-workspace'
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
  newDraftId,
  selectContent,
  serializeBranches,
  serializeDraft,
  activeDraft,
  reconcileContent,
  validBranchName,
  type BranchDraft,
} from '../features/problem/statement'
import ReasonAction from '../shared/components/ReasonAction.vue'
import { useAuthStore } from '../features/auth/stores/auth'
import { useLocale } from '../shared/i18n/useLocale'
import { useDomain } from '../shared/domain/useDomain'
import { usePageTitle } from '../shared/navigation/usePageTitle'
import { visibilityConceptFor } from '../shared/domain/object-visibility'
import { GLOBAL_DOMAIN_ID } from '../shared/domain/types'
import {
  canManageProblem,
  canAssignProblemPermissions,
} from '../features/problem/can-manage'
import RevisionHistoryDrawer from '../features/problem/components/RevisionHistoryDrawer.vue'
import ConfirmDialog from '../shared/components/ConfirmDialog.vue'

const route = useRoute()
const router = useRouter()
const { t } = useI18n()
const { locale } = useLocale()
const auth = useAuthStore()
const { domainPath, apiDomainId, kind } = useDomain()
/**
 * 公开性由归属域推导，创建表单不再提供可见性选择。
 * 个人主页的「出题」入口通过 ?domain=<用户UUID> 显式指定个人域归属。
 */
const explicitDomainId = computed(() => {
  const value = route.query.domain
  return typeof value === 'string' && value.length > 0 ? value : undefined
})
const effectiveKind = computed(() =>
  explicitDomainId.value ? 'personal' : kind.value,
)
const visibilityConcept = computed(() =>
  visibilityConceptFor(effectiveKind.value),
)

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
  isNew.value ? domainPath('/problems') : domainPath(`/problems/${slug.value}`),
)
function goBack() {
  void router.push(backTarget.value)
}

const banks = ref<ProblemBank[]>([])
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
 * 保存时与题目当前值比对，走独立的 /problems/{slug}/meta 端点。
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
function restoreMetaDrafts(snapshot: MetaDrafts) {
  tagDraft.value = snapshot.tags
  difficulty.value = snapshot.difficulty
  languageDraft.value = snapshot.languages
}

async function persistMeta() {
  if (!metaChanged()) return
  applyProblem(
    await problemApi.updateMeta(slug.value || problem.value!.slug, {
      tags: tagDraft.value,
      difficulty: difficulty.value,
      languages: languageDraft.value,
    }),
    false,
  )
}

const branchForms = ref<BranchDraft[]>([])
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
let pendingServerAutosave: Promise<void> | null = null
let editorSession = 0
// The API materializes inline judge assets to UUIDs; compare against the
// acknowledged input without replacing the editor with canonical response data.
const acknowledgedJudgeConfig = ref<JudgeConfig | null>(null)
/** 非抛错版脏检查：题面/配置/元数据任一与当前修订不同（自动保存触发器）。 */
const revisionDirty = computed(() => {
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
  return (
    sameJson(
      normalizedBranches.value,
      serializeBranches(buildBranchDrafts(revision.branches)),
    ) === false
  )
})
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
  if (selectedBranchId.value === draft.id)
    selectedBranchId.value = branchForms.value[Math.max(0, index - 1)].id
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
const draftKey = computed(
  () =>
    `oj.problem-draft-v2:${auth.user?.id ?? 'anonymous'}:${slug.value || problem.value?.slug || 'new'}`,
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
      JSON.stringify({ state: JSON.parse(snapshot), savedAt: Date.now() }),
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
      savedAt?: number
    }
    const state = parsed.state
    if (!state || !Array.isArray(state.branchForms)) return
    if (JSON.stringify(state) === JSON.stringify(serializeDraftState())) {
      localStorage.removeItem(draftKey.value)
      return
    }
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
    // 旧版本手稿没有稳定 id：补齐并让选中态落回原名对应的分支。
    for (const form of branchForms.value) if (!form.id) form.id = newDraftId()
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
async function discardDraft() {
  await pendingServerAutosave
  restoredDraftAt.value = null
  clearDraftStash()
  isLoading.value = true
  await load()
}

function applyProblem(detail: ProblemEditorSnapshot, clearStash = true) {
  acknowledgedJudgeConfig.value = null
  problem.value = detail
  const revision = detail.currentRevision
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
  const jobs = [
    problemApi.banks().then((result) => {
      if (session === editorSession)
        banks.value = result.items.filter((item) => item.isEnabled)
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
  referencesLoading.value = false
}

async function load() {
  const session = ++editorSession
  const target = slug.value
  initialLoadFailed.value = false
  isLoading.value = true
  problem.value = null
  errorMessage.value = ''
  const rawDraft = localStorage.getItem(draftKey.value)
  const references = loadReferenceData(session)
  try {
    if (isNew.value) {
      await references
      if (session !== editorSession) return
      slugValue.value = ''
      bankId.value =
        banks.value.find((item) => item.isPrimary)?.id ??
        banks.value[0]?.id ??
        ''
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
      applyProblem(snapshot)
    }
    draftBaseline = JSON.stringify(serializeDraftState())
    draftSavedSnapshot = ''
    if (rawDraft) applyRestoredDraft(rawDraft)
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

function buildUpdatePayload(
  reason: string,
  focusInvalid = true,
): ProblemUpdateRequest | null {
  const revision = problem.value?.currentRevision
  if (!revision) throw new Error(t('problemEditor.errors.notLoaded'))

  validateLocaleForms(focusInvalid)
  const config = parseTypeConfig()
  const nextBranchList = normalizedBranches.value
  const payload: ProblemUpdateRequest = {}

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
  if (
    !sameJson(
      nextBranchList,
      serializeBranches(buildBranchDrafts(revision.branches)),
    )
  )
    payload.branches = nextBranchList

  const hasChanges = Object.keys(payload).length > 0
  if (hasChanges && reason.trim()) payload.reason = reason.trim()
  return hasChanges ? payload : null
}

async function ensureCurrentRevisionIsPublished(detail: ProblemEditorSnapshot) {
  const revision = detail.currentRevision
  const alreadyCurrentAndActive =
    revision.state === 'active' &&
    Boolean(revision.publishedAt) &&
    detail.currentRevisionId === revision.id

  if (alreadyCurrentAndActive) return detail

  return problemApi.publish(slug.value || detail.slug, {
    revisionId: detail.currentRevisionId || revision.id,
    reason: t('problemEditor.reasons.autoActivate'),
  })
}

function draftReason() {
  return t('problemEditor.reasons.draft')
}

function publishReason() {
  return t('problemEditor.reasons.publish')
}

async function publishTestdata(reason: string): Promise<boolean> {
  if (testdataPanel.value) return testdataPanel.value.publish(reason)
  // Publish saved testdata even when its editor tab is not mounted.
  const snapshot = await testdataWorkspaceApi.read(slug.value)
  if (!snapshot.groups.some((group) => group.cases?.length)) return true
  await testdataWorkspaceApi.publish(slug.value, {
    ...workspacePayload({
      ...workspaceFromSnapshot(snapshot),
      typeCode: typeCode.value as TestCaseType,
    }),
    expectedVersion: snapshot.version,
    reason,
  })
  return true
}

/** 只更新已保存基线，绝不回填表单、切换面板、移动焦点或弹出通知。 */
async function autosaveToServer() {
  const session = editorSession
  const targetSlug = slug.value
  const snapshot = JSON.stringify(serializeDraftState())
  const reason = t('problemEditor.reasons.autosave')
  const stillCurrent = () =>
    session === editorSession && targetSlug === slug.value
  try {
    const payload = buildUpdatePayload(reason, false)
    const metadata = metaChanged() ? snapshotMetaDrafts() : null
    if (payload) {
      const updated = await persistRevision(payload, reason)
      if (!stillCurrent()) return
      problem.value = updated
      if (payload.typeConfig) acknowledgedJudgeConfig.value = payload.typeConfig
    }
    if (metadata) {
      const updated = await problemApi.updateMeta(targetSlug, metadata)
      if (!stillCurrent()) return
      problem.value = updated
    }
    // 请求期间继续输入时，保留最新手稿，并在下一轮保存这些新改动。
    if (snapshot === JSON.stringify(serializeDraftState())) clearDraftStash()
    else autosaveTick()
  } catch {
    // 校验或网络失败保留输入与本地手稿，下一轮自动重试。
    if (stillCurrent()) autosaveTick()
  }
}

/** 服务端自动保存：有改动时每分钟落一次草稿（不发布）。 */
function serverAutosaveTick() {
  if (
    isLoading.value ||
    isSaving.value ||
    pendingServerAutosave ||
    restoringRevisionId.value ||
    configUploads.value > 0 ||
    isNew.value ||
    !canManage.value ||
    isRetracted.value ||
    isExposing.value ||
    historyOpen.value ||
    branchForms.value.some((draft) => !draft.title.trim()) ||
    pausedForTests()
  )
    return
  if (!revisionDirty.value && !metaChanged()) return
  pendingServerAutosave = autosaveToServer().finally(() => {
    pendingServerAutosave = null
  })
}

function persistRevision(payload: ProblemUpdateRequest, reason: string) {
  const before = buildBranchDrafts(problem.value!.currentRevision.branches)
  const changed = branchForms.value.filter((draft) => {
    const previous = before.find((item) => item.branch === draft.branch)
    return (
      !previous || !sameJson(serializeDraft(draft), serializeDraft(previous))
    )
  })
  // 只有替换这一分支即可精确重现整个载荷时，才使用轻量端点。
  if (
    payload.branches &&
    changed.length === 1 &&
    Object.keys(payload).every(
      (key) => key === 'branches' || key === 'reason',
    ) &&
    sameJson(
      before.map((draft) =>
        serializeDraft(draft.branch === changed[0].branch ? changed[0] : draft),
      ),
      payload.branches,
    )
  )
    return problemApi.replaceBranch(slug.value, {
      ...serializeDraft(changed[0]),
      reason: reason.trim() || draftReason(),
    })
  return problemApi.update(slug.value, payload)
}

/** 测试数据面板处于保存暂停态时不做自动保存（避免覆盖恢复流程）。 */
function pausedForTests() {
  return testdataPanel.value?.paused === true
}

/**
 * 统一保存：题面/配置/元数据，以及显式发布时的测试数据发布。
 * publish=false 只落草稿修订；publish=true 追加发布（题目 + 测试数据）。
 */
async function save(reason: string, publish: boolean) {
  if (configUploads.value || isSaving.value) return
  // 显式保存等待当前自动保存结束，再捕获此刻最新输入。
  if (pendingServerAutosave) {
    isSaving.value = true
    await pendingServerAutosave
    isSaving.value = false
  }
  errorMessage.value = ''
  successMessage.value = ''
  // 权限前置：身份已知且明确无权时直接提示（而不是被表单校验误导）；
  // 身份未加载完成时照常提交，由后端 403 兜底。
  if (!isNew.value && auth.user && !canManage.value) {
    errorMessage.value = t('problemEditor.errors.forbidden')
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
      // 前端核验 slug（与 openapi pattern 一致），不合法不发起创建请求。
      const slugIssue = validateSlug(slugValue.value)
      if (slugIssue) throw new Error(slugIssue)
      const config = parseTypeConfig()
      const created = await problemApi.create({
        slug: slugValue.value.trim(),
        bankId: bankId.value || undefined,
        // 归属域随创建上下文：主题库→根域（省略走后端默认），团队页→团队域，
        // 个人页→个人域。body 字段为严格 UUID，根域哨兵 `0` 不能直接发送。
        domainId: explicitDomainId.value ?? apiDomainId.value,
        // 公开性由归属域推导（全域=public、团队=域内 private、个人=private），
        // 创建者不可选择；跨域公开只能由管理员映像（expose）。
        visibility: visibilityConcept.value.problemVisibility,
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
      await router.push(domainPath(`/problems/${created.slug}/edit`))
      applyProblem(
        publish ? await ensureCurrentRevisionIsPublished(created) : created,
      )
      return
    }

    const payload = buildUpdatePayload(reason)
    const testdataChanged = Boolean(testdataPanel.value?.dirty)
    if (!publish && testdataPanel.value && !(await testdataPanel.value.leave()))
      return
    if (!publish && !payload && !metaChanged()) {
      successMessage.value = t(
        testdataChanged
          ? 'problemEditor.draftSaved'
          : 'problemEditor.noChanges',
      )
      return
    }
    if (payload) {
      const updated = await persistRevision(payload, reason)
      // applyProblem 会按回包重置标签/难度/语言草稿——先快照再恢复，
      // 否则同次保存里的元数据改动会被静默丢弃（历史 bug）。
      const metaSnapshot = snapshotMetaDrafts()
      applyProblem(updated, false)
      restoreMetaDrafts(metaSnapshot)
    }
    const hadMetaChanges = metaChanged()
    try {
      await persistMeta()
    } catch (metaError) {
      errorMessage.value = getApiErrorMessage(
        metaError,
        t('problemEditor.errors.metaSaveFailed'),
      )
      return
    }
    if (publish) {
      // 所有配置先写入草稿，再显式发布题目修订和测试数据。
      applyProblem(
        await ensureCurrentRevisionIsPublished(problem.value!),
        false,
      )
      if (!(await publishTestdata(reason))) return
    }
    clearDraftStash()
    successMessage.value = publish
      ? payload || hadMetaChanges
        ? t('problemEditor.savedPublished')
        : t('problemEditor.publishedOnly')
      : payload
        ? t('problemEditor.draftSaved')
        : t('problemEditor.metaSaved')
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(
      error,
      t('problemEditor.errors.saveFailed'),
    )
  } finally {
    isSaving.value = false
  }
}

function restoreReason(revision: ProblemRevision) {
  return t('problemEditor.reasons.restore', {
    revisionNo: revision.revisionNo,
  })
}

async function restoreRevision(revision: ProblemRevision, reason: string) {
  restoringRevisionId.value = revision.id
  await pendingServerAutosave
  errorMessage.value = ''
  successMessage.value = ''
  try {
    applyProblem(
      await problemApi.restoreRevision(slug.value, revision.id, {
        reason: reason.trim() || restoreReason(revision),
      }),
    )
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

/* ---------------- 题目管理（原详情页侧栏动作收拢至此） ---------------- */

const actionMessage = useNotificationMessage('success')
/** 域内题目（团队/个人域，而非根域主题库）才有“全站公开”。 */
const isDomainOwned = computed(
  () =>
    Boolean(problem.value?.domainId) &&
    problem.value?.domainId !== GLOBAL_DOMAIN_ID,
)
const isPlatformAdmin = computed(() => auth.user?.role === 'admin')
const isRetracted = computed(
  () =>
    problem.value?.currentRevision.state === 'retracted' ||
    Boolean(problem.value?.deletedAt),
)
const isRejudging = ref(false)
const rejudgeDialog = ref<InstanceType<typeof ConfirmDialog> | null>(null)
async function rejudgeAll() {
  if (isRejudging.value || !isPlatformAdmin.value) return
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
const isExposing = ref(false)
const deleteDialog = ref<InstanceType<typeof ConfirmDialog> | null>(null)
const deleteConfirmMessage = computed(() =>
  t('problem.deleteConfirmMessage', {
    title: selectedForm.value?.title || problem.value?.slug || '',
  }),
)

function askDelete() {
  deleteDialog.value?.show()
}

/** 删除（回收站）：确认后 retract，修订历史完整保留。 */
async function retractProblem(reason: string) {
  isSaving.value = true
  actionMessage.value = ''
  errorMessage.value = ''
  try {
    await pendingServerAutosave
    await problemApi.retract(slug.value, {
      reason: reason.trim() || t('problemEditor.reasons.autoRetract'),
    })
    applyProblem(await problemApi.detail(slug.value))
    actionMessage.value = t('problem.deleted')
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    isSaving.value = false
  }
}

async function restoreProblem(reason: string) {
  isSaving.value = true
  actionMessage.value = ''
  errorMessage.value = ''
  try {
    await pendingServerAutosave
    applyProblem(
      await problemApi.restore(slug.value, {
        reason: reason.trim() || t('problemEditor.reasons.autoRestoreProblem'),
      }),
    )
    actionMessage.value = t('problem.restored')
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    isSaving.value = false
  }
}

/** 全站公开/取消（平台管理员，域内题目）。 */
async function exposeProblem(reason: string) {
  if (!problem.value) return
  isExposing.value = true
  actionMessage.value = ''
  try {
    await pendingServerAutosave
    applyProblem(
      await problemApi.expose(slug.value, {
        exposed: !problem.value.isGloballyExposed,
        reason: reason.trim(),
      }),
    )
    actionMessage.value = problem.value.isGloballyExposed
      ? t('problem.exposeUpdated.exposed')
      : t('problem.exposeUpdated.unexposed')
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    isExposing.value = false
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
onBeforeRouteLeave(async () => {
  if (editorPanel.value === 'testdata' && testdataPanel.value)
    return await testdataPanel.value.leave()
  return true
})
onBeforeRouteUpdate(async (to) => {
  // 同一题目内仅测试数据面板需要离开前落盘；切题时同样先落盘。
  if (
    editorPanel.value === 'testdata' &&
    testdataPanel.value &&
    to.params.slug === route.params.slug
  )
    return await testdataPanel.value.leave()
  return true
})

let serverAutosaveTimer = 0
watch(slug, () => {
  if (!isNew.value) void load()
})
onMounted(() => {
  void load()
  draftTimer = window.setInterval(autosaveTick, DRAFT_INTERVAL_MS)
  serverAutosaveTimer = window.setInterval(serverAutosaveTick, 60_000)
})
onBeforeUnmount(() => {
  editorSession++
  window.clearInterval(draftTimer)
  window.clearInterval(serverAutosaveTimer)
})
</script>

<template>
  <section class="page problem-editor-page">
    <a class="back-link" href="javascript:void(0)" @click.prevent="goBack">
      ← {{ isNew ? $t('problem.list') : $t('problem.detail') }}
    </a>

    <div class="page-heading editor-heading">
      <div class="editor-heading-title">
        <p class="eyebrow">
          {{ $t('personalProblem.title') }}
        </p>
        <h1>
          {{ isNew ? $t('personalProblem.new') : $t('personalProblem.edit') }}
        </h1>
      </div>
      <p class="muted editor-status">
        <template v-if="isSaving"> {{ $t('common.loading') }}… </template>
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
              class="danger editor-action editor-action--danger"
              :disabled="isLoading || isSaving"
              @click="askDelete"
            >
              {{ $t('problemEditor.manage.delete') }}
            </button>
            <button
              v-else
              type="button"
              class="secondary editor-action editor-action--restore"
              :disabled="isLoading || isSaving"
              @click="
                restoreProblem(t('problemEditor.reasons.autoRestoreProblem'))
              "
            >
              {{ $t('problemEditor.manage.restore') }}
            </button>
            <ReasonAction
              v-if="problem && isPlatformAdmin && isDomainOwned"
              :action-label="
                problem.isGloballyExposed
                  ? $t('problem.revokeExpose')
                  : $t('problemEditor.manage.expose')
              "
              :auto-reason="
                problem.isGloballyExposed
                  ? $t('problem.reasons.revokeExpose')
                  : $t('problem.reasons.expose')
              "
              button-class="secondary editor-action"
              :disabled="isLoading || isSaving || isExposing"
              @run="exposeProblem"
            />
          </template>
          <button
            v-if="isPlatformAdmin"
            type="button"
            class="secondary editor-action"
            :disabled="isLoading || isRejudging || isSaving"
            @click="rejudgeDialog?.show()"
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
          :action-label="
            isSaving ? $t('common.loading') : $t('problemEditor.saveDraft')
          "
          :auto-reason="draftReason()"
          button-class="secondary editor-action"
          :disabled="isLoading || isSaving || configUploads > 0"
          @run="(reason: string) => save(reason, false)"
        />
        <ReasonAction
          :action-label="
            isSaving ? $t('common.loading') : $t('problemEditor.savePublish')
          "
          :auto-reason="publishReason()"
          button-class="primary editor-action editor-action--publish"
          :disabled="isLoading || isSaving || configUploads > 0"
          @run="(reason: string) => save(reason, true)"
        />
      </div>
    </div>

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

    <div v-if="isLoading" class="card status-card">
      {{ $t('common.loading') }}
    </div>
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
              (referencesLoading || referenceError)
            "
            class="status-card"
            role="status"
          >
            <template v-if="referencesLoading">{{
              $t('common.loading')
            }}</template>
            <template v-else
              >{{ referenceError }}
              <button
                type="button"
                class="secondary"
                @click="loadReferenceData()"
              >
                {{ $t('common.retry') }}
              </button></template
            >
          </div>
          <form
            v-if="editorPanel === 'config'"
            class="card form-grid"
            @submit.prevent="save(draftReason(), false)"
          >
            <!-- 归属说明：可见性由创建上下文的域决定，不可选择 -->
            <p class="span-2 domain-ownership-notice">
              {{ $t(visibilityConcept.noticeKey) }}
              <span class="mono">
                ({{ visibilityConcept.problemVisibility }})
              </span>
            </p>
            <div class="span-2 problem-config-grid">
              <div class="form-grid problem-config-fields">
                <label>
                  {{ $t('problemEditor.fields.slug') }}
                  <input
                    v-model="slugValue"
                    :disabled="!isNew"
                    required
                    pattern="[a-z0-9][a-z0-9_\-]+"
                    minlength="2"
                    maxlength="128"
                  />
                </label>
                <label>
                  {{ $t('problemEditor.fields.bank') }}
                  <select v-model="bankId" :disabled="!isNew">
                    <option
                      v-for="bank in banks"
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
            v-else-if="editorPanel === 'testdata'"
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
            v-else-if="editorPanel === 'grants' && canAssignGrants"
            :slug="slug"
          />

          <template v-else-if="editorPanel === 'statement'">
            <!-- 新建态：本页只收集 slug + 题面，其余配置创建后在完整编辑页填。 -->
            <label v-if="isNew" class="new-problem-slug">
              {{ $t('problemEditor.fields.slug') }}
              <input
                v-model="slugValue"
                pattern="[a-z0-9][a-z0-9_\-]+"
                maxlength="64"
                required
              />
            </label>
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
                    <button
                      type="button"
                      class="secondary"
                      :disabled="branchForms.indexOf(selectedForm) === 0"
                      :title="$t('problemEditor.moveBranchLeft')"
                      @click="moveBranch(selectedForm, -1)"
                    >
                      ←
                    </button>
                    <button
                      type="button"
                      class="secondary"
                      :disabled="
                        branchForms.indexOf(selectedForm) ===
                        branchForms.length - 1
                      "
                      :title="$t('problemEditor.moveBranchRight')"
                      @click="moveBranch(selectedForm, 1)"
                    >
                      →
                    </button>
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
        @restore="
          (revision: ProblemRevision, reason: string) =>
            restoreRevision(revision, reason)
        "
        @close="historyOpen = false"
      />
    </template>

    <ConfirmDialog
      ref="rejudgeDialog"
      :title="$t('problemEditor.rejudgeAll')"
      :message="$t('problemEditor.rejudgeConfirm')"
      @confirm="rejudgeAll"
    />
    <!-- 删除确认：进入回收站，管理员可随时恢复 -->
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
  margin-bottom: 20px;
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
.editor-save-actions :deep(.editor-action--restore) {
  --action-color: light-dark(#15803d, #86efac);
  --button-hover-overlay: #22c55e1a;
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
  padding: 14px 24px;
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
  padding: 20px;
}
.editor-panel > .card {
  padding: 0;
  border: 0;
  border-radius: 0;
  box-shadow: none;
}
.editor-panel > .language-tabs {
  margin: 0 0 16px;
}
.editor-panel :deep(.testdata-panel) {
  display: grid;
  gap: 16px;
}
@media (max-width: 800px) {
  .editor-save-actions {
    justify-content: flex-start;
    margin-left: 0;
  }
}
@media (max-width: 480px) {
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
    padding: 14px;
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
