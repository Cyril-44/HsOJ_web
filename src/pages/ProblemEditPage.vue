<script setup lang="ts">
import { useNotificationMessage } from '../shared/notifications/notifications'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  onBeforeRouteLeave,
  onBeforeRouteUpdate,
  useRoute,
  useRouter,
} from 'vue-router'
import { useI18n } from 'vue-i18n'
import { problemApi } from '../features/problem/api'
import type {
  LanguageCatalogEntry,
  LocalizedContent,
  ProblemBank,
  ProblemDetail,
  ProblemDifficulty,
  ProblemLanguage,
  ProblemRevision,
  ProblemType,
  ProblemUpdateRequest,
} from '../features/problem/types'
import LanguageManager from '../features/problem/components/LanguageManager.vue'
import TestdataWorkspacePanel from '../features/problem/components/TestdataWorkspacePanel.vue'
import { LANGUAGE_CATALOG } from '../features/problem/problem-languages'
import { validateSlug } from '../shared/forms/validation'
import { getApiErrorMessage } from '../shared/api/http'
import JudgeConfigEditor from '../features/problem/components/JudgeConfigEditor.vue'
import {
  defaultJudgeConfig,
  serializeJudgeConfig,
  type JudgeConfig,
} from '../features/problem/judge-config'
import StatementEditor from '../features/problem/components/StatementEditor.vue'
import StatementRenderer from '../features/problem/components/StatementRenderer.vue'
import TagInput from '../features/problem/components/TagInput.vue'
import {
  createLocaleDraft,
  serializeLocales,
  serializeDraft,
  selectContent,
  supportedLocales,
  activeDraft,
  reconcileContent,
  type LocaleDraft,
} from '../features/problem/statement'
import ReasonAction from '../shared/components/ReasonAction.vue'
import { useAuthStore } from '../features/auth/stores/auth'
import type { Locale } from '../shared/i18n/types'
import { useLocale } from '../shared/i18n/useLocale'
import { useDomain } from '../shared/domain/useDomain'
import { visibilityConceptFor } from '../shared/domain/object-visibility'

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

// ── 选项卡：题面 / 题目配置 / 测试数据 / 历史记录 ──
// ?tab= 仅在进入页面时读取一次（/testdata 旧地址重定向会带上 tab=testdata）；
// 切换选项卡纯组件内状态，不写 URL——编辑器内容不应随选项卡切换而重载。
const EDITOR_TABS = ['statement', 'config', 'testdata', 'history'] as const
type EditorPanel = (typeof EDITOR_TABS)[number]
function initialPanel(): EditorPanel {
  const tab = typeof route.query.tab === 'string' ? route.query.tab : ''
  if (
    (EDITOR_TABS as readonly string[]).includes(tab) &&
    !(isNew.value && (tab === 'testdata' || tab === 'history'))
  )
    return tab as EditorPanel
  return isNew.value ? 'config' : 'statement'
}
const editorPanel = ref<EditorPanel>(initialPanel())
watch(isNew, (value) => {
  // 新建态没有测试数据/历史；创建完成后跳回题面。
  editorPanel.value = value ? 'config' : 'statement'
})

const backTarget = computed(() =>
  isNew.value ? domainPath('/problems') : domainPath(`/problems/${slug.value}`),
)
/** 从列表/详情进入时走历史返回（保留列表筛选状态）。 */
function goBack() {
  if (window.history.state?.back != null) router.back()
  else void router.push(backTarget.value)
}

const banks = ref<ProblemBank[]>([])
const types = ref<ProblemType[]>([])
const problem = ref<ProblemDetail | null>(null)
const slugValue = ref('')
const bankId = ref('')
const typeCode = ref('traditional')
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
function configBusy(busy: boolean) {
  configUploads.value = Math.max(0, configUploads.value + (busy ? 1 : -1))
}
/**
 * 标签与难度是可变元数据（不进修订历史）：编辑页本地暂存，
 * 保存时与题目当前值比对，走独立的 /problems/{slug}/meta 端点。
 */
const tagDraft = ref<string[]>([])
const difficulty = ref<ProblemDifficulty>(0)
/** 可用语言钉死列表草稿（meta 全量替换；空数组 = 回退旧语义）。 */
const languageDraft = ref<ProblemLanguage[]>([])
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

async function persistMeta() {
  if (!metaChanged()) return
  applyProblem(
    await problemApi.updateMeta(slug.value || problem.value!.slug, {
      tags: tagDraft.value,
      difficulty: difficulty.value,
      languages: languageDraft.value,
    }),
  )
}

const localeForms = ref<LocaleDraft[]>([])
const selectedLocale = ref<Locale>(locale.value)

const isLoading = ref(true)
const isSaving = ref(false)
const restoringRevisionId = ref('')
const errorMessage = useNotificationMessage('error')
const successMessage = useNotificationMessage('success')

const normalizedLocales = computed(() => serializeLocales(localeForms.value))
const previewRevision = ref<ProblemRevision | null>(null)
const historyLocale = ref<Locale>(locale.value)
const historyContent = computed(() =>
  selectContent(previewRevision.value?.locales ?? [], historyLocale.value),
)
const selectedForm = computed(
  () =>
    localeForms.value.find((item) => item.locale === selectedLocale.value) ??
    localeForms.value[0],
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

function withDefaultLocales(locales: LocalizedContent[]) {
  return supportedLocales.map((code) =>
    createLocaleDraft(
      code,
      locales.find((item) => item.locale === code),
    ),
  )
}
function validateLocaleForms() {
  if (!localeForms.value.some((item) => item.title.trim()))
    throw new Error(t('statement.languageRequired'))
  for (const content of normalizedLocales.value) {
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
const draftSavedAt = ref<number | null>(null)
const restoredDraftAt = ref<number | null>(null)
let draftBaseline = ''
let draftSavedSnapshot = ''
let draftTimer = 0
const draftKey = computed(
  () =>
    `oj.problem-draft:${auth.user?.id ?? 'anonymous'}:${slug.value || problem.value?.slug || 'new'}`,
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
    localeForms: localeForms.value,
  }
}
function resetDraftBaseline() {
  draftBaseline = JSON.stringify(serializeDraftState())
  draftSavedSnapshot = ''
  draftSavedAt.value = null
}
function clearDraftStash() {
  localStorage.removeItem(draftKey.value)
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
    draftSavedAt.value = Date.now()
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
    if (!state || !Array.isArray(state.localeForms)) return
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
    localeForms.value = state.localeForms
    restoredDraftAt.value = parsed.savedAt ?? Date.now()
    draftSavedSnapshot = JSON.stringify(serializeDraftState())
    draftSavedAt.value = restoredDraftAt.value
  } catch {
    localStorage.removeItem(draftKey.value)
  }
}
async function discardDraft() {
  restoredDraftAt.value = null
  clearDraftStash()
  isLoading.value = true
  await load()
}

function applyProblem(detail: ProblemDetail) {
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
  const nextForms = withDefaultLocales(revision.locales)
  for (const draft of nextForms) {
    const previous = localeForms.value.find(
      (item) => item.locale === draft.locale,
    )
    if (previous && previous.mode === draft.mode)
      reconcileContent(activeDraft(previous), draft.drafts[draft.mode]!)
  }
  localeForms.value = nextForms
  selectedLocale.value =
    selectContent(revision.locales, selectedLocale.value)?.locale ??
    locale.value
  // 服务端已确认的内容落地后，手稿即失效。
  clearDraftStash()
}

async function loadReferenceData() {
  const [bankResult, typeResult] = await Promise.all([
    problemApi.banks(),
    problemApi.types(),
  ])
  banks.value = bankResult.items.filter((item) => item.isEnabled)
  types.value = typeResult.items.filter((item) => item.isEnabled)
  // 语言目录：后端端点未上线时回退内置目录。
  languageCatalog.value = await problemApi
    .languageCatalog()
    .then((result) => result.items)
    .catch(() => LANGUAGE_CATALOG)
}

async function load() {
  isLoading.value = true
  errorMessage.value = ''
  // applyProblem 会清掉手稿暂存，先取出原始手稿再加载。
  const rawDraft = localStorage.getItem(draftKey.value)
  try {
    await loadReferenceData()
    if (isNew.value) {
      slugValue.value = ''
      bankId.value =
        banks.value.find((item) => item.isPrimary)?.id ??
        banks.value[0]?.id ??
        ''
      typeCode.value = types.value[0]?.code ?? 'traditional'
      localeForms.value = withDefaultLocales([])
      tagDraft.value = []
      difficulty.value = 0
      languageDraft.value = []
    } else {
      applyProblem(await problemApi.detail(slug.value))
    }
    // 基线 = 服务端内容；随后尝试恢复手稿（恢复态记入手稿快照，不立刻重存）。
    draftBaseline = JSON.stringify(serializeDraftState())
    draftSavedSnapshot = ''
    draftSavedAt.value = null
    if (rawDraft) applyRestoredDraft(rawDraft)
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(
      error,
      t('problemEditor.errors.loadFailed'),
    )
  } finally {
    isLoading.value = false
  }
}

function buildUpdatePayload(reason: string): ProblemUpdateRequest | null {
  const revision = problem.value?.currentRevision
  if (!revision) throw new Error(t('problemEditor.errors.notLoaded'))

  validateLocaleForms()
  const config = parseTypeConfig()
  const nextLocales = normalizedLocales.value
  const payload: ProblemUpdateRequest = {}

  // 可见性不在此修改：由归属域推导（object-visibility.ts），跨域公开走管理员 expose。
  if (typeCode.value !== revision.typeCode) payload.typeCode = typeCode.value
  if (!sameJson(config, revision.typeConfig ?? {})) payload.typeConfig = config
  if (Number(timeLimitMs.value) !== revision.timeLimitMs)
    payload.timeLimitMs = Number(timeLimitMs.value)
  if (Number(memoryLimitKb.value) !== revision.memoryLimitKb)
    payload.memoryLimitKb = Number(memoryLimitKb.value)
  if (
    !sameJson(
      nextLocales,
      serializeLocales(withDefaultLocales(revision.locales)),
    )
  )
    payload.locales = nextLocales

  const hasChanges = Object.keys(payload).length > 0
  if (hasChanges && reason.trim()) payload.reason = reason.trim()
  return hasChanges ? payload : null
}

async function ensureCurrentRevisionIsPublished(detail: ProblemDetail) {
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

function automaticSaveReason() {
  return t('problemEditor.reasons.manualSave')
}

async function save(reason: string) {
  if (configUploads.value || isSaving.value) return
  errorMessage.value = ''
  successMessage.value = ''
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
        locales: normalizedLocales.value,
        typeCode: typeCode.value,
        typeConfig: Object.keys(config).length > 0 ? config : undefined,
        timeLimitMs: Number(timeLimitMs.value),
        memoryLimitKb: Number(memoryLimitKb.value),
        reason: reason.trim() || automaticSaveReason(),
      })
      applyProblem(await ensureCurrentRevisionIsPublished(created))
      // 标签/难度不进 create body（后端 decode 严格拒绝未知字段），创建成功后
      // 立即写入元数据；该端点未上线时报错但题目本体已创建成功。
      try {
        await persistMeta()
      } catch (metaError) {
        errorMessage.value = getApiErrorMessage(
          metaError,
          t('problemEditor.errors.metaSaveFailed'),
        )
      }
      await router.push(domainPath(`/problems/${created.slug}/edit`))
      return
    }

    const payload = buildUpdatePayload(reason)
    if (!payload && !metaChanged()) {
      successMessage.value = t('problemEditor.noChanges')
      return
    }
    if (payload) {
      const before = withDefaultLocales(problem.value!.currentRevision.locales)
      const changed = localeForms.value.filter(
        (draft, index) =>
          !sameJson(serializeDraft(draft), serializeDraft(before[index])),
      )
      let updated: ProblemDetail
      if (
        payload.locales &&
        changed.length === 1 &&
        Object.keys(payload).every(
          (key) => key === 'locales' || key === 'reason',
        )
      ) {
        const content = {
          ...serializeDraft(changed[0]),
          reason: reason.trim() || automaticSaveReason(),
        }
        updated = await problemApi.replaceLocale(slug.value, content)
      } else updated = await problemApi.update(slug.value, payload)
      applyProblem(await ensureCurrentRevisionIsPublished(updated))
    }
    try {
      await persistMeta()
    } catch (metaError) {
      errorMessage.value = getApiErrorMessage(
        metaError,
        t('problemEditor.errors.metaSaveFailed'),
      )
      return
    }
    successMessage.value = payload
      ? t('problemEditor.saved')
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

function actorLabel(actorId: string | undefined) {
  if (!actorId) return '—'
  if (actorId === auth.user?.id) return t('common.currentUser')
  return `${actorId.slice(0, 8)}…`
}

function formatDateTime(value: string | null) {
  return value
    ? new Intl.DateTimeFormat(locale.value, {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(new Date(value))
    : '—'
}

function formatMemoryKb(kb: number) {
  return kb >= 1024 ? `${Math.round(kb / 1024)} MiB` : `${kb} KiB`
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

onMounted(() => {
  void load()
  draftTimer = window.setInterval(autosaveTick, DRAFT_INTERVAL_MS)
})
onBeforeUnmount(() => window.clearInterval(draftTimer))
</script>

<template>
  <section class="page problem-editor-page">
    <a
      class="back-link"
      href="javascript:void(0)"
      @click.prevent="goBack"
    >
      ← {{ isNew ? $t('problem.list') : $t('problem.detail') }}
    </a>

    <div class="page-heading">
      <div>
        <p class="eyebrow">
          {{ $t('personalProblem.title') }}
        </p>
        <h1>
          {{ isNew ? $t('personalProblem.new') : $t('personalProblem.edit') }}
        </h1>
        <p
          v-if="draftSavedAt"
          class="muted draft-hint"
        >
          {{ $t('problemEditor.draft.savedAt', { time: formatDateTime(new Date(draftSavedAt).toISOString()) }) }}
        </p>
      </div>
      <ReasonAction
        :action-label="isSaving ? $t('common.loading') : $t('common.save')"
        :auto-reason="automaticSaveReason()"
        button-class="primary"
        :disabled="isLoading || isSaving || configUploads > 0"
        @run="save"
      />
    </div>

    <div
      v-if="restoredDraftAt"
      class="card draft-restored"
      role="status"
    >
      <span>
        {{ $t('problemEditor.draft.restored', { time: formatDateTime(new Date(restoredDraftAt).toISOString()) }) }}
      </span>
      <button
        type="button"
        class="secondary"
        @click="discardDraft"
      >
        {{ $t('problemEditor.draft.discard') }}
      </button>
    </div>

    <div
      v-if="isLoading"
      class="card status-card"
    >
      {{ $t('common.loading') }}
    </div>
    <template v-else>
      <div
        class="tabs editor-tabs"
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
          v-if="!isNew"
          type="button"
          role="tab"
          :aria-selected="editorPanel === 'history'"
          :class="{ active: editorPanel === 'history' }"
          @click="editorPanel = 'history'"
        >
          {{ $t('problemEditor.editorTabs.history') }}
        </button>
      </div>

      <form
        v-if="editorPanel === 'config'"
        class="card form-grid"
        @submit.prevent="save(automaticSaveReason())"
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
                pattern="[a-z0-9][a-z0-9_-]+"
                minlength="2"
                maxlength="128"
              >
            </label>
            <label>
              {{ $t('problemEditor.fields.bank') }}
              <select
                v-model="bankId"
                :disabled="!isNew"
              >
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
              {{ $t('problemEditor.fields.timeLimit') }}
              <input
                v-model.number="timeLimitMs"
                type="number"
                min="100"
                max="60000"
                step="100"
                required
              >
            </label>
            <label>
              {{ $t('problemEditor.fields.memoryLimit') }}
              <input
                v-model.number="memoryLimitKb"
                type="number"
                min="1024"
                max="8388608"
                step="1024"
                required
              >
            </label>
            <label>
              {{ $t('problemEditor.fields.difficulty') }}
              <input
                v-model.number="difficulty"
                type="number"
                min="0"
                step="1"
              >
            </label>
          </div>
        </div>
        <div class="editor-field span-2">
          <span class="field-label">{{ $t('problemEditor.fields.tags') }}</span>
          <TagInput v-model="tagDraft" />
          <p class="muted field-hint">
            {{ $t('tag.hint') }}
          </p>
        </div>
        <div class="editor-field span-2">
          <span class="field-label">{{ $t('problemEditor.fields.languages') }}</span>
          <LanguageManager
            v-model="languageDraft"
            :catalog="languageCatalog"
          />
          <p class="muted field-hint">
            {{ $t('problemEditor.languagesHint') }}
          </p>
        </div>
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
      />

      <template v-else-if="editorPanel === 'statement'">
        <div class="tabs language-tabs">
          <button
            v-for="form in localeForms"
            :key="form.locale"
            :class="{ active: selectedLocale === form.locale }"
            type="button"
            @click="selectedLocale = form.locale"
          >
            {{ form.locale }}
          </button>
        </div>

        <section
          v-if="selectedForm"
          class="card locale-editor"
        >
          <div class="section-heading">
            <h2>{{ selectedForm.locale }}</h2>
            <span class="muted">
              {{ $t('problemEditor.currentRevision') }}: #{{
                problem?.currentRevision.revisionNo ?? '—'
              }}
            </span>
          </div>

          <label>
            {{ $t('problemEditor.fields.title') }}
            <input
              v-model="selectedForm.title"
              maxlength="255"
            >
          </label>

          <p class="muted">
            {{ $t('statement.languageHint') }}
          </p>
          <StatementEditor
            :key="selectedForm.locale"
            v-model="localeForms[localeForms.indexOf(selectedForm)]"
          />
        </section>
      </template>

      <!-- 历史记录：浏览修订 + 预览 + 恢复 -->
      <template v-else-if="editorPanel === 'history' && problem">
        <section class="card data-table revision-history">
          <h2>{{ $t('problemEditor.revisionHistory') }}</h2>
          <div class="data-row data-head revision-grid">
            <span>{{ $t('problemEditor.revision') }}</span>
            <span>{{ $t('problemEditor.state') }}</span>
            <span>{{ $t('problemEditor.visibility') }}</span>
            <span>{{ $t('problemEditor.changedBy') }}</span>
            <span>{{ $t('problemEditor.reason') }}</span>
            <span>{{ $t('problemEditor.createdAt') }}</span>
            <span>{{ $t('problemEditor.publishedAt') }}</span>
            <span>{{ $t('common.actions') }}</span>
          </div>
          <div
            v-for="revision in problem.revisions"
            :key="revision.id"
            class="data-row revision-grid"
          >
            <span>#{{ revision.revisionNo }}</span>
            <span>{{ revision.state }}</span>
            <span>{{ revision.visibility }}</span>
            <span :title="revision.createdBy">
              {{ actorLabel(revision.createdBy) }}
            </span>
            <span class="table-note">
              {{ revision.reason || '—' }}
            </span>
            <span>{{ formatDateTime(revision.createdAt) }}</span>
            <span>{{ formatDateTime(revision.publishedAt) }}</span>
            <span class="table-actions">
              <button
                type="button"
                @click="previewRevision = revision"
              >
                {{ $t('statement.preview') }}
              </button>
              <ReasonAction
                :action-label="$t('common.restore')"
                :auto-reason="restoreReason(revision)"
                button-class="small-button"
                :disabled="
                  restoringRevisionId === revision.id ||
                    revision.id === problem.currentRevisionId
                "
                @run="(reason: string) => restoreRevision(revision, reason)"
              />
            </span>
          </div>
        </section>
        <section
          v-if="previewRevision"
          class="card"
        >
          <div class="inline-toolbar">
            <h2>#{{ previewRevision.revisionNo }}</h2>
            <button
              type="button"
              @click="previewRevision = null"
            >
              {{ $t('common.cancel') }}
            </button>
          </div>
          <dl class="revision-preview-meta">
            <div>
              <dt>{{ $t('problemEditor.state') }}</dt>
              <dd>{{ previewRevision.state }}</dd>
            </div>
            <div>
              <dt>{{ $t('problemEditor.visibility') }}</dt>
              <dd>{{ previewRevision.visibility }}</dd>
            </div>
            <div>
              <dt>{{ $t('problemEditor.fields.type') }}</dt>
              <dd>{{ previewRevision.typeCode }}</dd>
            </div>
            <div>
              <dt>{{ $t('problemEditor.fields.timeLimit') }}</dt>
              <dd>{{ previewRevision.timeLimitMs }} ms</dd>
            </div>
            <div>
              <dt>{{ $t('problemEditor.fields.memoryLimit') }}</dt>
              <dd>{{ formatMemoryKb(previewRevision.memoryLimitKb) }}</dd>
            </div>
            <div>
              <dt>{{ $t('problemEditor.changedBy') }}</dt>
              <dd>{{ actorLabel(previewRevision.createdBy) }}</dd>
            </div>
            <div>
              <dt>{{ $t('problemEditor.reason') }}</dt>
              <dd>{{ previewRevision.reason || '—' }}</dd>
            </div>
            <div>
              <dt>{{ $t('problemEditor.createdAt') }}</dt>
              <dd>{{ formatDateTime(previewRevision.createdAt) }}</dd>
            </div>
            <div>
              <dt>{{ $t('problemEditor.publishedAt') }}</dt>
              <dd>{{ formatDateTime(previewRevision.publishedAt) }}</dd>
            </div>
          </dl>
          <select
            :value="historyContent?.locale"
            @change="
              historyLocale = ($event.target as HTMLSelectElement).value as Locale
            "
          >
            <option
              v-for="item in previewRevision.locales.filter((item) =>
                item.title.trim(),
              )"
              :key="item.locale"
              :value="item.locale"
            >
              {{ item.locale }}
            </option>
          </select>
          <h2>{{ historyContent?.title }}</h2>
          <StatementRenderer
            v-if="historyContent"
            :content="historyContent"
          />
        </section>
      </template>
    </template>
  </section>
</template>

<style scoped>
.editor-tabs {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(0, 1fr));
  margin-top: 0;
}
.editor-tabs button {
  padding: 10px 16px;
  font-weight: 700;
}
.editor-tabs button.active {
  background: var(--primary);
  color: white;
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
.draft-hint {
  font-size: 12px;
  margin-top: 2px;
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
</style>
