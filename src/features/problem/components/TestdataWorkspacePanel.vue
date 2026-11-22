<script setup lang="ts">
import '../testdata-recovery'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useAuthStore } from '../../../features/auth/stores/auth'
import type { TestCaseType } from '../types'
import { resourceGeneration } from '../../../shared/files/resources'
import { getApiErrorMessage } from '../../../shared/api/http'
import { notify } from '../../../shared/notifications/notifications'
import TestdataWorkspaceEditor from './TestdataWorkspaceEditor.vue'
import { useProblemEditorSession } from '../editor-session'
import ProblemFilesPanel from './ProblemFilesPanel.vue'
import SplitPane from '../../../shared/components/SplitPane.vue'
import { pairForDrop, type TreeFile } from '../file-tree'
import { createDraftGroup, createDraftCase } from '../testdata-draft'
import type { ImportPlan } from '../problem-package'
import {
  emptyWorkspace,
  workspacePayload,
  testdataWorkspaceApi,
  workspaceFromSnapshot,
  workspaceSignature,
  type TestdataDocument,
  type TestdataSnapshot,
} from '../testdata-workspace'

/**
 * 测试数据工作台面板：作为题目编辑页「测试数据」选项卡嵌入。
 * 路由级离开守卫由宿主页面（ProblemEditPage）通过 expose 的 leave()
 * 接管——组件内不能再注册 onBeforeRouteLeave。
 */
const props = defineProps<{
  slug: string
  problemLimits?: { timeLimitMs: number; memoryLimitKb: number }
  /** 题目当前类型（唯一来源：题目配置）；草稿文档的 typeCode 跟随它。 */
  problemType?: string
}>()
const emit = defineEmits<{
  problemLimitsChanged: [value: { timeLimitMs: number; memoryLimitKb: number }]
  setJudgeAsset: [
    role:
      'interactor' | 'checker' | 'header' | 'harness' | 'prepend' | 'append',
    file: { id: string; path: string },
  ]
}>()
const coordinator = useProblemEditorSession()
const workspaceEditor = ref<InstanceType<
  typeof TestdataWorkspaceEditor
> | null>(null)
const auth = useAuthStore()
const { t } = useI18n()
const document = ref(emptyWorkspace()),
  version = ref(0),
  saved = ref('')
const loading = ref(true),
  ready = ref(false),
  saving = ref(false),
  uploading = ref(false),
  paused = ref(false)
const loadError = ref('')
const recoveryConflict = ref(false)
const dirty = computed(() => workspaceSignature(document.value) !== saved.value)
/** 题型唯一来源是题目配置：题目类型变化时同步到草稿文档（保存载荷随行）。 */
watch(
  () => props.problemType,
  (type) => {
    if (type && document.value.typeCode !== type)
      document.value.typeCode = type as TestCaseType
  },
  { immediate: true },
)
const recoveryKey = computed(
  () => `oj.testdata-draft:${auth.user?.id ?? 'anonymous'}:${props.slug}`,
)
let timer: ReturnType<typeof setTimeout> | undefined
let pending: Promise<boolean> | undefined
let context = 0
let alive = true
let suppressSchedule = false
function persistRecovery() {
  if (!ready.value || !auth.user || !dirty.value) return
  try {
    localStorage.setItem(
      recoveryKey.value,
      JSON.stringify({
        version: version.value,
        document: document.value,
        reason: t('testdataWorkspace.reasons.recoverLocal'),
      }),
    )
  } catch {
    notify(t('testdataWorkspace.recoveryStorageFailed'), 'error')
  }
}
function accept(snapshot: TestdataSnapshot) {
  version.value = snapshot.version
  document.value = workspaceFromSnapshot(snapshot)
  // 初始化时跟随当前题型，不因页面加载时的同步触发自动保存。
  if (props.problemType && document.value.typeCode !== props.problemType)
    document.value.typeCode = props.problemType as TestCaseType
  saved.value = workspaceSignature(document.value)
}

async function load() {
  const run = ++context
  ready.value = false
  loading.value = true
  loadError.value = ''
  paused.value = false
  recoveryConflict.value = false
  try {
    const snapshot = await testdataWorkspaceApi.read(props.slug)
    if (run !== context || !alive) return
    accept(snapshot)
    const raw = localStorage.getItem(recoveryKey.value)
    if (raw) {
      const local = JSON.parse(raw) as {
        version: number
        document: TestdataDocument
      }
      if (local.document && Array.isArray(local.document.groups)) {
        document.value = local.document
        if (local.version !== snapshot.version) {
          recoveryConflict.value = true
          version.value = local.version
          paused.value = true
          notify(t('testdataWorkspace.recoveryConflict'), 'error')
        } else notify(t('testdataWorkspace.recoveredLocal'), 'info')
      }
    }
    ready.value = true
    if (dirty.value && !paused.value) schedule()
  } catch (error) {
    if (run === context) loadError.value = getApiErrorMessage(error)
    notify(getApiErrorMessage(error), 'error')
  } finally {
    if (run === context) loading.value = false
  }
}
const unregister = coordinator.register((strict) => {
  if (recoveryConflict.value) {
    if (strict) throw new Error(t('problemScope.recoveryConflict'))
    return null
  }
  if (!ready.value || !dirty.value || loading.value) return null
  if (uploading.value || !(workspaceEditor.value?.commitScores() ?? true)) {
    if (strict) throw new Error(t('testdataWorkspace.waitUpload'))
    return null
  }
  const snapshot = JSON.parse(
    JSON.stringify(document.value),
  ) as TestdataDocument
  const signature = workspaceSignature(snapshot)
  const payload = workspacePayload(snapshot)
  return {
    changes: {
      testdata: { subtaskMode: payload.subtaskMode, groups: payload.groups },
    },
    reconcile: async () => {
      try {
        const fresh = await testdataWorkspaceApi.read(props.slug)
        const normalized = workspaceFromSnapshot(fresh)
        if (props.problemType && normalized.typeCode !== props.problemType)
          normalized.typeCode = props.problemType as TestCaseType
        return workspaceSignature(normalized) === signature
      } catch {
        return false
      }
    },
    accept: (ack) => {
      version.value = ack.version
      saved.value = signature
      paused.value = false
      if (workspaceSignature(document.value) === signature)
        localStorage.removeItem(recoveryKey.value)
      else persistRecovery()
    },
  }
})
const unregisterSync = coordinator.registerSync(async (snapshot) => {
  if (!alive || !ready.value || loading.value || uploading.value || dirty.value)
    return
  const remoteVersion =
    snapshot.sectionVersions?.testdata ?? snapshot.currentRevision.revisionNo
  const localVersion =
    coordinator.sectionVersions.value.testdata ?? coordinator.version.value
  if (remoteVersion <= localVersion) return
  const run = context
  try {
    const fresh = await testdataWorkspaceApi.read(props.slug)
    if (
      !alive ||
      run !== context ||
      !ready.value ||
      loading.value ||
      uploading.value ||
      dirty.value
    )
      return
    suppressSchedule = true
    try {
      accept(fresh)
      coordinator.acceptSectionVersion('testdata', remoteVersion)
    } finally {
      suppressSchedule = false
    }
    void refreshFiles()
  } catch {
    // Background testdata sync is best-effort.
  }
})
async function save(reason: string): Promise<boolean> {
  if (!ready.value || uploading.value || !auth.user) return false
  saving.value = true
  pending = coordinator
    .flush(reason)
    .then(() => true)
    .catch((error) => {
      paused.value = true
      persistRecovery()
      notify(getApiErrorMessage(error), 'error')
      return false
    })
    .finally(() => {
      saving.value = false
    })
  const result = await pending
  pending = undefined
  return result
}
function useRecoveredDraft() {
  recoveryConflict.value = false
  paused.value = false
  schedule()
}
function schedule() {
  if (ready.value && dirty.value && !paused.value && !uploading.value)
    coordinator.schedule()
}
watch(
  document,
  () => {
    if (!loading.value && !suppressSchedule) {
      persistRecovery()
      // 手动保存按钮已移除：失败暂停后，用户的下一次编辑即重试自动保存。
      if (!recoveryConflict.value) paused.value = false
      schedule()
    }
  },
  { deep: true, flush: 'sync' },
)
watch(uploading, (value) => {
  if (!value) schedule()
})
/** 供宿主在切走选项卡/离开路由前调用：上传中阻止，脏数据自动落盘。 */
const filesPanel = ref<InstanceType<typeof ProblemFilesPanel> | null>(null)
/** 文件 id → 相对路径（编辑回存沿用原路径用）。 */
const pathById = computed(
  () =>
    new Map(
      filesPanel.value
        ? (filesPanel.value.files as Array<{ id: string; path: string }>).map(
            (f) => [f.id, f.path],
          )
        : [],
    ),
)
function pathOf(fileId: string): string | undefined {
  return pathById.value.get(fileId)
}
/** 编辑回存上传了新文件：刷新左侧树（保留勾选/展开）。 */
async function refreshFiles() {
  try {
    filesPanel.value?.reload?.()
  } catch {
    // 刷新失败不阻断编辑。
  }
}
/** 编辑器所需的宿主接口（拖拽 + 回存路径解析）。 */
const editorPanel = computed(() => ({
  draggedFiles,
  applyDroppedFiles,
  pathOf,
}))

/** 题目级时空（题目修订的字段）：编辑器顶部行确认后写入题目修订。 */
async function updateProblemLimits(value: {
  timeLimitMs: number
  memoryLimitKb: number
}) {
  emit('problemLimitsChanged', value)
  try {
    await coordinator.flush(t('testdataWorkspace.problemLimitsReason'))
    notify(t('testdataWorkspace.problemLimitsSaved'), 'success')
  } catch (error) {
    notify(getApiErrorMessage(error), 'error')
  }
}

/** fileId → 草稿引用列表（徽标 + 查看引用弹窗的数据源）。 */
const fileReferences = computed<
  Record<
    string,
    Array<{ source: string; group: string; caseNo: number; role: string }>
  >
>(() => {
  const map: Record<
    string,
    Array<{ source: string; group: string; caseNo: number; role: string }>
  > = {}
  const push = (id: string, group: string, caseNo: number, role: string) => {
    ;(map[id] ??= []).push({ source: 'draft', group, caseNo, role })
  }
  for (const group of document.value.groups)
    group.cases.forEach((item, index) => {
      if (item.input?.fileId)
        push(item.input.fileId, group.name || 'default', index + 1, 'input')
      if (item.expectedOutput?.fileId)
        push(
          item.expectedOutput.fileId,
          group.name || 'default',
          index + 1,
          'answer',
        )
    })
  return map
})

/** 文件空间批量导入：识别出的分组/用例**合并**进现有草稿（保留既有分组）。 */
function applyImport(plan: ImportPlan) {
  const planGroups = plan.groups.map((group, index) =>
    createDraftGroup({
      name: group.name || `Subtask ${index + 1}`,
      score: group.score ?? 0,
      cases: group.cases.map((item) =>
        createDraftCase({
          input: { fileId: item.inputId },
          ...(item.answerId
            ? { expectedOutput: { fileId: item.answerId } }
            : {}),
        }),
      ),
    }),
  )
  if (plan.groups.length > 1) {
    document.value = {
      ...document.value,
      subtaskMode: true,
      groups: [...document.value.groups, ...planGroups],
    }
  } else {
    // 单组导入：并入当前文档的第一个分组，不强制开启子任务模式。
    const target = document.value.groups[0] ?? planGroups[0]
    if (document.value.groups.length === 0)
      document.value = { ...document.value, groups: [planGroups[0]] }
    else target.cases.push(...planGroups[0].cases)
  }
  notify(t('problemFiles.applied'), 'success')
}

/**
 * 拖拽落点（分组卡片或单个测试点小方格）：
 * - 分组：按基底名自动配对生成测试点（X.in + X.out/.ans）；
 * - 小方格：填充对应角色（.out/.ans → 答案，其余 → 输入），已配对的
 *   对侧若在同批拖拽中也一并补上。
 */
function applyDroppedFiles(
  groupIndex: number,
  dropped: TreeFile[],
  caseIndex?: number,
) {
  const group = document.value.groups[groupIndex]
  if (!group) return
  if (caseIndex !== undefined) {
    const item = group.cases[caseIndex]
    if (!item) return
    for (const file of dropped) {
      const answer = /\.(out|ans)$/i.test(file.path)
      if (answer) item.expectedOutput = { fileId: file.id }
      else item.input = { fileId: file.id }
    }
    notify(t('problemFiles.caseFilled'), 'success')
    return
  }
  const pairs = pairForDrop(dropped)
  for (const pair of pairs)
    group.cases.push(
      createDraftCase({
        input: pair.input ? { fileId: pair.input.id } : undefined,
        expectedOutput: pair.answer ? { fileId: pair.answer.id } : undefined,
      }),
    )
  notify(t('problemFiles.dropped', { count: pairs.length }), 'success')
}

/** 拖拽中的文件（右侧放置目标查询；无拖拽返回空）。 */
function draggedFiles(): TreeFile[] {
  return filesPanel.value?.isDragging()
    ? (filesPanel.value.selectedFiles as TreeFile[])
    : []
}

async function leave(): Promise<boolean> {
  if (!(workspaceEditor.value?.commitScores() ?? true)) return false
  if (uploading.value) {
    notify(t('testdataWorkspace.waitUpload'), 'info')
    return false
  }
  if (pending) await pending
  return (
    !dirty.value ||
    !ready.value ||
    (await save(t('testdataWorkspace.reasons.leave')))
  )
}
function beforeUnload(event: BeforeUnloadEvent) {
  if (!dirty.value && !uploading.value) return
  persistRecovery()
  // Browsers cannot await CAPTCHA/network on unload. Block accidental loss and keep a scoped recovery copy.
  event.preventDefault()
  event.returnValue = ''
}
function hidden() {
  if (globalThis.document.visibilityState === 'hidden') {
    persistRecovery()
    if (dirty.value && !paused.value)
      void save(t('testdataWorkspace.reasons.leave'))
  }
}
watch(
  resourceGeneration,
  () => {
    context++
    clearTimeout(timer)
    ready.value = false
    paused.value = true
    document.value = emptyWorkspace()
    saved.value = workspaceSignature(document.value)
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i)
      if (key?.startsWith('oj.testdata-draft:')) localStorage.removeItem(key)
    }
  },
  { flush: 'sync' },
)
watch(coordinator.reload, () => {
  if (ready.value) void load()
})
watch(
  () => props.slug,
  () => void load(),
)
onMounted(() => {
  void load()
  window.addEventListener('beforeunload', beforeUnload)
  globalThis.document.addEventListener('visibilitychange', hidden)
})
onBeforeUnmount(() => {
  unregister()
  unregisterSync()
  alive = false
  context++
  clearTimeout(timer)
  window.removeEventListener('beforeunload', beforeUnload)
  globalThis.document.removeEventListener('visibilitychange', hidden)
})
defineExpose({ leave, dirty, paused, draggedFiles, applyDroppedFiles })
</script>
<template>
  <section class="testdata-panel stack">
    <p v-if="loadError" class="card" role="alert">
      {{ loadError }}
      <button type="button" @click="load">
        {{ $t('common.retry') }}
      </button>
    </p>
    <p v-else-if="loading" class="card">
      {{ $t('common.loading') }}
    </p>
    <template v-else-if="ready">
      <p v-if="paused" class="card" role="status">
        {{
          $t(
            recoveryConflict
              ? 'problemScope.recoveryConflict'
              : 'testdataWorkspace.savePaused',
          )
        }}
        <button
          v-if="recoveryConflict"
          type="button"
          @click="useRecoveredDraft"
        >
          {{ t('problemScope.useLocal') }}
        </button>
      </p>
      <SplitPane
        :storage-key="`oj.testdata.split:${slug}`"
        class="testdata-split"
      >
        <template #left>
          <ProblemFilesPanel
            ref="filesPanel"
            :slug="slug"
            :problem-type="problemType ?? document.typeCode"
            :references="fileReferences"
            @imported="applyImport"
            @set-judge-asset="(role, file) => emit('setJudgeAsset', role, file)"
          />
        </template>
        <template #right>
          <div class="testdata-editor-col">
            <TestdataWorkspaceEditor
              ref="workspaceEditor"
              v-model="document"
              :slug="slug"
              :panel="editorPanel"
              :problem-limits="problemLimits"
              @busy="uploading = $event"
              @file-written="refreshFiles"
              @problem-limits="updateProblemLimits"
            />
          </div>
        </template>
      </SplitPane>
    </template>
  </section>
</template>
<style scoped>
/* 布局交给 SplitPane（左右占比可拖拽，窄屏自动堆叠）。 */
.testdata-split {
  min-height: 420px;
}
.testdata-editor-col {
  min-width: 0;
  padding-left: 12px;
}
.testdata-split :deep(.group-card) {
  border: 0;
  border-radius: 0;
  box-shadow: none;
  padding: 12px 4px;
  border-bottom: 1px solid var(--border);
}
.testdata-split :deep(.split-pane__divider) {
  flex-basis: 12px;
  margin: 0 4px;
}
.testdata-split :deep(.split-pane__divider::after) {
  content: '';
  position: relative;
  width: 4px;
  height: 36px;
  border-radius: 2px;
  background: var(--primary);
}
@media (max-width: 899px) {
  .testdata-editor-col {
    padding-left: 0;
  }
}
</style>
