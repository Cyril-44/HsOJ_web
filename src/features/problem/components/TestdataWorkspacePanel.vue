<script setup lang="ts">
import '../testdata-recovery'
import { validateDraft } from '../testdata-draft'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useAuthStore } from '../../../features/auth/stores/auth'
import type { TestCaseType } from '../types'
import { resourceGeneration } from '../../../shared/files/resources'
import { getApiErrorMessage } from '../../../shared/api/http'
import { problemApi } from '../api'
import { notify } from '../../../shared/notifications/notifications'
import TestdataWorkspaceEditor from './TestdataWorkspaceEditor.vue'
import TestdataScoreSummary from './TestdataScoreSummary.vue'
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
  type TestdataHistoryEntry,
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
    role: 'interactor' | 'checker' | 'header' | 'harness' | 'prepend' | 'append',
    file: { id: string; path: string },
  ]
}>()
const workspaceEditor = ref<InstanceType<typeof TestdataWorkspaceEditor> | null>(null)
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
const loadError = ref(''),
  restoreDialog = ref<HTMLDialogElement>(),
  history = ref<TestdataHistoryEntry[]>([])
const restoreReasons = ref<Record<number, string>>({})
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
const busy = computed(
  () => loading.value || saving.value || uploading.value || !ready.value,
)
let timer: ReturnType<typeof setTimeout> | undefined
let pending: Promise<boolean> | undefined
let context = 0
let alive = true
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
  saved.value = workspaceSignature(document.value)
  // 草稿里存的旧题型让位于题目当前类型（题型唯一来源：题目配置）。
  // 先记 saved 再同步：题型差异计入 dirty，离开守卫才会把新题型落盘。
  if (props.problemType && document.value.typeCode !== props.problemType)
    document.value.typeCode = props.problemType as TestCaseType
  savedFileIds = collectFileIds(document.value)
}

/** 草稿引用的全部文件 id（输入/答案两侧）。 */
function collectFileIds(doc: TestdataDocument): Set<string> {
  const ids = new Set<string>()
  for (const group of doc.groups)
    for (const item of group.cases) {
      if (item.input?.fileId) ids.add(item.input.fileId)
      if (item.expectedOutput?.fileId) ids.add(item.expectedOutput.fileId)
    }
  return ids
}

/** 上次落盘版本引用的文件集合：本次保存的新增文件写入历史 reason。 */
let savedFileIds = new Set<string>()
function describeAddedFiles(snapshot: TestdataDocument): string {
  const added = [...collectFileIds(snapshot)].filter(
    (id) => !savedFileIds.has(id),
  )
  if (!added.length) return ''
  const shown = added
    .slice(0, 8)
    .map((id) => pathById.value.get(id) ?? `#${id.slice(0, 8)}`)
  if (added.length > 8)
    shown.push(
      t('testdataWorkspace.reasons.filesAddedMore', { n: added.length - 8 }),
    )
  return t('testdataWorkspace.reasons.filesAdded', { files: shown.join('、') })
}
async function load() {
  const run = ++context
  ready.value = false
  loading.value = true
  loadError.value = ''
  paused.value = false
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
async function save(reason: string, publish = false): Promise<boolean> {
  clearTimeout(timer)
  if (!(workspaceEditor.value?.commitScores() ?? true)) return false
  if (publish) {
    const errors = validateDraft(document.value.groups)
    if (errors.length) {
      notify(errors.map((key) => t(key)).join('；'), 'error')
      return false
    }
  }
  while (pending) {
    if (!(await pending)) return false
  }
  if (!ready.value || uploading.value || !auth.user) return false
  if (!dirty.value && !publish) return true
  const run = context,
    session = resourceGeneration.value,
    target = props.slug,
    key = recoveryKey.value
  const snapshot = JSON.parse(
    JSON.stringify(document.value),
  ) as TestdataDocument
  const signature = workspaceSignature(snapshot)
  saving.value = true
  pending = (async () => {
    try {
      const filesNote = describeAddedFiles(snapshot)
      const payload = {
        ...workspacePayload(snapshot),
        expectedVersion: version.value,
        reason: filesNote ? `${reason}；${filesNote}` : reason,
      }
      // Prevent an in-flight upload from writing a draft after account/logout changes.
      if (run !== context || session !== resourceGeneration.value) return false
      const response = publish
        ? (await testdataWorkspaceApi.publish(target, payload)).draft
        : await testdataWorkspaceApi.save(target, payload)
      if (run !== context || session !== resourceGeneration.value) return false
      version.value = response.version
      saved.value = signature
      savedFileIds = collectFileIds(snapshot)
      paused.value = false
      if (workspaceSignature(document.value) === signature)
        localStorage.removeItem(key)
      else persistRecovery()
      if (publish) notify(t('testdataWorkspace.published'), 'success')
      return true
    } catch (error) {
      if (run === context) {
        paused.value = true
        persistRecovery()
        notify(getApiErrorMessage(error), 'error')
      }
      return false
    } finally {
      saving.value = false
    }
  })()
  const result = await pending
  pending = undefined
  return result
}
function schedule() {
  clearTimeout(timer)
  if (ready.value && dirty.value && !paused.value && !uploading.value)
    timer = setTimeout(
      () => void save(t('testdataWorkspace.reasons.auto')),
      1200,
    )
}
watch(
  document,
  () => {
    if (!loading.value) {
      persistRecovery()
      // 手动保存按钮已移除：失败暂停后，用户的下一次编辑即重试自动保存。
      paused.value = false
      schedule()
    }
  },
  { deep: true, flush: 'sync' },
)
watch(uploading, (value) => {
  if (!value) schedule()
})
async function openHistory() {
  if (busy.value) return
  try {
    history.value = (await testdataWorkspaceApi.history(props.slug)).items
    for (const entry of history.value)
      restoreReasons.value[entry.version] = t(
        'testdataWorkspace.reasons.restore',
        { n: entry.version },
      )
    restoreDialog.value?.showModal()
  } catch (error) {
    notify(getApiErrorMessage(error), 'error')
  }
}
async function restore(entry: TestdataHistoryEntry, reason: string) {
  clearTimeout(timer)
  // Preserve pending edits as their own historical draft before restoring.
  if (
    dirty.value &&
    !paused.value &&
    !(await save(t('testdataWorkspace.reasons.beforeRestore')))
  )
    return
  saving.value = true
  try {
    if (paused.value)
      version.value = (await testdataWorkspaceApi.read(props.slug)).version
    const snapshot = await testdataWorkspaceApi.restore(
      props.slug,
      entry.version,
      version.value,
      reason,
    )
    loading.value = true
    accept(snapshot)
    localStorage.removeItem(recoveryKey.value)
    paused.value = false
    restoreDialog.value?.close()
    notify(t('testdataWorkspace.restored'), 'success')
  } catch (error) {
    notify(getApiErrorMessage(error), 'error')
  } finally {
    loading.value = false
    saving.value = false
  }
}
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
  try {
    const updated = await problemApi.update(props.slug, {
      timeLimitMs: value.timeLimitMs,
      memoryLimitKb: value.memoryLimitKb,
      reason: t('testdataWorkspace.problemLimitsReason'),
    })
    emit('problemLimitsChanged', {
      timeLimitMs: updated.currentRevision.timeLimitMs,
      memoryLimitKb: updated.currentRevision.memoryLimitKb,
    })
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
  alive = false
  context++
  clearTimeout(timer)
  window.removeEventListener('beforeunload', beforeUnload)
  globalThis.document.removeEventListener('visibilitychange', hidden)
})
/** 发布调用：校验并发布当前草稿。 */
async function publish(reason: string): Promise<boolean> {
  if (dirty.value && !(await save(t('testdataWorkspace.reasons.auto'))))
    return false
  return save(reason, true)
}

defineExpose({ leave, dirty, publish, paused, draggedFiles, applyDroppedFiles })
</script>
<template>
  <section class="testdata-panel stack">
    <div class="testdata-toolbar">
      <p class="muted testdata-status">
        {{
          saving
            ? $t('testdataWorkspace.saving')
            : dirty
              ? $t('testdataWorkspace.unsaved')
              : $t('testdataWorkspace.saved')
        }}
        <span v-if="version">· #{{ version }}</span>
      </p>
      <!-- 保存/发布收拢到编辑页顶部（保存草稿 / 发布）；此处仅保留历史恢复。 -->
      <div class="button-row">
        <button
          type="button"
          class="secondary"
          :disabled="busy"
          @click="openHistory"
        >
          {{ $t('testdataWorkspace.restore') }}
        </button>
      </div>
    </div>
    <p
      v-if="loadError"
      class="card"
      role="alert"
    >
      {{ loadError }}
      <button
        type="button"
        @click="load"
      >
        {{ $t('common.retry') }}
      </button>
    </p>
    <p
      v-else-if="loading"
      class="card"
    >
      {{ $t('common.loading') }}
    </p>
    <template v-else-if="ready">
      <p
        v-if="paused"
        class="card"
        role="status"
      >
        {{ $t('testdataWorkspace.savePaused') }}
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
    <dialog
      ref="restoreDialog"
      class="restore-dialog"
    >
      <h2>{{ $t('testdataWorkspace.restore') }}</h2>
      <p v-if="!history.length">
        {{ $t('common.empty') }}
      </p>
      <div
        v-for="entry in history"
        :key="entry.version"
        class="history-row"
      >
        <span>#{{ entry.version }} · {{ new Date(entry.updatedAt).toLocaleString()
        }}<br>{{ entry.reason }}</span>
        <details class="history-score-preview">
          <summary>{{ $t('problemEditor.history.scores') }}</summary>
          <TestdataScoreSummary :groups="entry.groups" />
        </details>
        <label>{{ $t('problemEditor.reason')
        }}<input
          v-model="restoreReasons[entry.version]"
          maxlength="2048"
        ></label>
        <button
          type="button"
          :disabled="saving || !restoreReasons[entry.version]?.trim()"
          @click="restore(entry, restoreReasons[entry.version].trim())"
        >
          {{ $t('common.restore') }}
        </button>
      </div>
      <button
        type="button"
        @click="restoreDialog?.close()"
      >
        {{ $t('common.cancel') }}
      </button>
    </dialog>
  </section>
</template>
<style scoped>
.testdata-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}
.testdata-status {
  margin: 0;
}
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
  flex-basis: 3px;
  margin: 0 4px;
  border-radius: 0;
}
@media (max-width: 899px) {
  .testdata-editor-col {
    padding-left: 0;
  }
}
.restore-dialog {
  width: min(720px, 94vw);
  max-height: 80vh;
  overflow: auto;
  padding: 24px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface-raised);
  color: var(--text);
  background: var(--surface, #fff);
  color: var(--text, #222);
}
.restore-dialog::backdrop {
  background: #0007;
}
.history-row {
  display: flex;
  justify-content: space-between;
  align-items: start;
  flex-wrap: wrap;
  gap: 16px;
  padding: 12px 0;
  border-bottom: 1px solid #8883;
}
</style>
