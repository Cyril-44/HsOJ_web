<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, toRaw, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { parseLimitInput } from '../limit-input'
import { switchSubtaskMode, type TestdataDocument } from '../testdata-workspace'
import type { DraftGroup, DraftCase } from '../testdata-draft'
import {
  createDraftCase,
  createDraftGroup,
  countCases,
} from '../testdata-draft'
import type { TestAsset } from '../types'
import { autoAssetName } from '../file-tree'
import { formatScoreInput, parseScoreInput } from '../testdata-draft'
import { createProblemFilesApi } from '../problem-files-api'
import { useProblemEditorSession } from '../editor-session'
import { downloadBatchFiles } from '../../file/api'
import { notify } from '../../../shared/notifications/notifications'
import TestdataAssetEditor from './TestdataAssetEditor.vue'
import ConfirmDialog from '../../../shared/components/ConfirmDialog.vue'
const model = defineModel<TestdataDocument>({ required: true })
const { t } = useI18n()
const problemFilesApi = createProblemFilesApi(useProblemEditorSession())
const props = defineProps<{
  slug: string
  /** 题目级时空（继承基准，题目修订的字段）。 */
  problemLimits?: { timeLimitMs: number; memoryLimitKb: number } | null
  /** 宿主（TestdataWorkspacePanel）：提供拖拽中的文件与落点应用。 */
  panel?: {
    draggedFiles: () => Array<{ id: string; path: string; size: number }>
    applyDroppedFiles: (
      groupIndex: number,
      dropped: Array<{ id: string; path: string; size: number }>,
      caseIndex?: number,
    ) => void
    /** 文件 id → 相对路径（回存沿用原路径）。 */
    pathOf: (fileId: string) => string | undefined
  } | null
}>()
const emit = defineEmits<{
  problemLimits: [value: { timeLimitMs: number; memoryLimitKb: number }]
  busy: [value: boolean]
  fileWritten: []
}>()
let uploadCount = 0
/** 展开编辑的测试点（行内下拉，无弹窗）。 */
const selected = ref<DraftCase>(),
  uploading = ref(false),
  /** 弹窗标题序号：编辑取原序号，新建取组内末尾 +1。 */
  caseNo = ref(1)
/** 待确认的删除：keys = 要删的测试点，anchor = 确认气泡挂靠的行。 */
const pendingDelete = ref<{ keys: string[]; anchor: string } | null>(null)
/** 测试点行右键菜单（屏幕坐标 + 所在行）。 */
const caseMenu = ref<{ x: number; y: number; key: string } | null>(null)
/** 编辑已有测试点前的快照，「放弃」时还原。 */
let snapshot: DraftCase | undefined
const recordInteraction = computed({
  get: () => selected.value?.config?.recordInteraction !== false,
  set: (value: boolean) => {
    if (selected.value)
      selected.value.config = {
        ...selected.value.config,
        recordInteraction: value,
      }
  },
})
const total = computed(() => countCases(model.value.groups))
let pendingGroup: DraftGroup | undefined
/** 文件树拖入：分组卡片与小方格都是放置目标（pointer-drag 由树发起）。 */
const dropHint = ref<number | null>(null)
const dropCaseHint = ref<string | null>(null)
function onGroupDragOver(event: DragEvent, groupIndex: number) {
  if (!props.panel?.draggedFiles().length) return
  event.preventDefault()
  dropHint.value = groupIndex
}
function onGroupDragLeave(groupIndex: number) {
  if (dropHint.value === groupIndex) dropHint.value = null
}
function onGroupDrop(event: DragEvent, groupIndex: number) {
  const dragged = props.panel?.draggedFiles() ?? []
  dropHint.value = null
  if (!dragged.length) return
  event.preventDefault()
  props.panel?.applyDroppedFiles(groupIndex, dragged)
}
function onCaseDragOver(event: DragEvent, key: string) {
  if (!props.panel?.draggedFiles().length) return
  event.preventDefault()
  dropCaseHint.value = key
}
function onCaseDragLeave(key: string) {
  if (dropCaseHint.value === key) dropCaseHint.value = null
}
function onCaseDrop(event: DragEvent, groupIndex: number, caseIndex: number) {
  const dragged = props.panel?.draggedFiles() ?? []
  dropCaseHint.value = null
  if (!dragged.length) return
  event.preventDefault()
  props.panel?.applyDroppedFiles(groupIndex, dragged, caseIndex)
}

/* ---------------------- 指针拖拽的落点追踪与松手 ---------------------- */

/**
 * 树面板的拖拽是 pointer 拖拽（无 HTML5 dragstart），dragover/drop 不会
 * 触发；这里在 window 上跟踪指针位置，用 elementFromPoint 命中落点
 * （小方格优先于分组卡片），松手时应用拖入的文件。
 */
function hitDropTarget(x: number, y: number) {
  const el = document.elementFromPoint(x, y)
  const tile = el?.closest('.case-table-row[data-key]') as HTMLElement | null
  if (tile?.dataset.key) {
    for (let g = 0; g < model.value.groups.length; g++) {
      const c = model.value.groups[g].cases.findIndex(
        (item) => item.key === tile.dataset.key,
      )
      if (c >= 0) return { groupIndex: g, caseIndex: c }
    }
  }
  const card = el?.closest('.group-card') as HTMLElement | null
  if (card?.dataset.index) {
    return { groupIndex: Number(card.dataset.index) }
  }
  return null
}
function onWindowPointerMove(event: PointerEvent) {
  if (!props.panel || !props.panel.draggedFiles().length) {
    dropHint.value = null
    dropCaseHint.value = null
    return
  }
  const hit = hitDropTarget(event.clientX, event.clientY)
  dropHint.value = hit && hit.caseIndex === undefined ? hit.groupIndex : null
  dropCaseHint.value =
    hit?.caseIndex !== undefined
      ? model.value.groups[hit.groupIndex].cases[hit.caseIndex].key
      : null
}
function onWindowPointerUp(event: PointerEvent) {
  if (!props.panel || !props.panel.draggedFiles().length) return
  const hit = hitDropTarget(event.clientX, event.clientY)
  dropHint.value = null
  dropCaseHint.value = null
  if (hit)
    props.panel.applyDroppedFiles(
      hit.groupIndex,
      props.panel.draggedFiles(),
      hit.caseIndex,
    )
}
onMounted(() => {
  window.addEventListener('pointermove', onWindowPointerMove)
  window.addEventListener('pointerup', onWindowPointerUp)
  window.addEventListener('mousedown', onWindowMouseDown)
  window.addEventListener('scroll', onWindowScrollClose, true)
  document.addEventListener('keydown', onKeydown, true)
})
onBeforeUnmount(() => {
  window.removeEventListener('pointermove', onWindowPointerMove)
  window.removeEventListener('pointerup', onWindowPointerUp)
  window.removeEventListener('mousedown', onWindowMouseDown)
  window.removeEventListener('scroll', onWindowScrollClose, true)
  document.removeEventListener('keydown', onKeydown, true)
})

/** Escape 先收浮层（右键菜单/确认气泡），再放弃当前编辑（焦点需在本编辑器内）。 */
const rootEl = ref<HTMLElement | null>(null)
function onKeydown(event: KeyboardEvent) {
  if (selected.value && saving.value.has(selected.value.key)) return
  if (event.key !== 'Escape') return
  if (caseMenu.value || pendingDelete.value) {
    caseMenu.value = null
    pendingDelete.value = null
    return
  }
  if (!selected.value || uploading.value) return
  if (!(event.target instanceof Node) || !rootEl.value?.contains(event.target))
    return
  event.stopPropagation()
  discard()
}

function toggleSubtasks(event: Event) {
  switchSubtaskMode(model.value, (event.target as HTMLInputElement).checked)
}
function otherGroupNames(group: DraftGroup): string[] {
  return model.value.groups
    .filter((other) => other !== group && other.name.trim())
    .map((other) => other.name.trim())
}

function toggleDependency(group: DraftGroup, name: string) {
  const list = group.dependencyGroupNames
  const index = list.indexOf(name)
  if (index >= 0) list.splice(index, 1)
  else list.push(name)
}

function addGroup() {
  model.value.groups.push(
    createDraftGroup({
      name: `Subtask ${model.value.groups.length + 1}`,
      scoringType: 'group_min',
    }),
  )
}
async function open(item: DraftCase) {
  pendingDelete.value = null
  caseMenu.value = null
  if (selected.value?.key === item.key) {
    selected.value = undefined
    return
  }
  if (item.input?.fileId || item.expectedOutput?.fileId) {
    // 记录原文件路径与 id：路径供回存沿用（同名覆盖，仅单引用时）；
    // id 供回存后判断旧文件是否已无引用可删（多引用分叉修复）。
    for (const asset of [item.input, item.expectedOutput]) {
      if (asset?.fileId) {
        const path = props.panel?.pathOf?.(asset.fileId)
        originalPaths.set(asset, {
          ...(originalPaths.get(asset) ?? {}),
          ...(item.input === asset
            ? { input: path, inputId: asset.fileId }
            : { answer: path, answerId: asset.fileId }),
        })
      }
    }
  }
  selected.value = item
  // 放弃编辑时用于还原的快照。item 来自 v-for 的是响应式 Proxy，
  // structuredClone 无法克隆代理（DataCloneError），必须先 toRaw。
  snapshot = structuredClone(toRaw(item))
}
function setSubmissionFile(value: string) {
  if (!selected.value) return
  const config = { ...selected.value.config }
  if (value) config.submissionFile = value
  else delete config.submissionFile
  selected.value.config = config
}
function addCase(group: DraftGroup) {
  const item = createDraftCase({
    type: model.value.typeCode,
    input: { text: '' },
    expectedOutput: { text: '' },
  })
  pendingGroup = group
  caseNo.value =
    group.cases.length +
    1 +
    [...saving.value.values()].filter((pending) => pending === group).length
  void open(item)
}
/**
 * 完成：新增/编辑提交。内联文本资产回存到题目文件空间并改引用 fileId
 * （用户要求手动编辑的测试点文件也存左侧树；失败时保留 {text} 不阻断）。
 * 原本引用文件的编辑沿用原路径（同名覆盖语义：新记录入树、面板侧由
 * 宿主刷新；旧记录仍可被后端删除清理，此处只写新）。
 */
const saving = ref(new Map<string, DraftGroup | undefined>())
type CaseSaveContext = { slug: string; groupName: string; caseNo: number }

const selectedCaseKeys = ref<Set<string>>(new Set())
const groupSelection = computed(() => {
  const states = new Map<string, boolean | 'mixed'>()
  for (const group of model.value.groups) {
    const count = group.cases.filter((item) =>
      selectedCaseKeys.value.has(item.key),
    ).length
    states.set(
      group.key,
      count === 0 ? false : count === group.cases.length ? true : 'mixed',
    )
  }
  return states
})
function toggleSelectGroupCases(group: DraftGroup) {
  if (group.cases.length === 0) return
  const deselect = groupSelection.value.get(group.key) === true
  const next = new Set(selectedCaseKeys.value)
  for (const item of group.cases) {
    if (deselect) next.delete(item.key)
    else next.add(item.key)
  }
  selectedCaseKeys.value = next
}
function toggleCaseSelected(key: string, event: MouseEvent) {
  const next = new Set(selectedCaseKeys.value)
  if (next.has(key) && !event.ctrlKey && !event.metaKey) next.delete(key)
  else next.add(key)
  selectedCaseKeys.value = next
}
/** 文件引用显示名（路径优先）。 */
function assetLabel(
  asset: { fileId?: string; text?: string } | undefined,
): string {
  if (!asset) return '—'
  if (asset.fileId)
    return props.panel?.pathOf?.(asset.fileId) ?? `#${asset.fileId.slice(0, 8)}`
  return t('testdataWorkspace.inlineText')
}

/* ── 每组的「统一设置」输入（表格顶部行；Enter/✓ 才写入） ── */
/** number 输入的 v-model 会自动转数字：统一按文本处理。 */
function asText(value: unknown): string {
  return value === null || value === undefined ? '' : String(value)
}
const unifiedTime = ref<Record<string, string>>({}),
  unifiedMemory = ref<Record<string, string>>({})

function normalizeProblemLimit(kind: 'time' | 'memory') {
  const target = kind === 'time' ? problemTimeDraft : problemMemoryDraft
  const parsed = parseLimitInput(asText(target.value), kind)
  if (typeof parsed === 'number') target.value = String(parsed)
}

function normalizeUnifiedLimit(groupKey: string, kind: 'time' | 'memory') {
  const map = kind === 'time' ? unifiedTime.value : unifiedMemory.value
  const parsed = parseLimitInput(asText(map[groupKey]), kind)
  if (typeof parsed === 'number') map[groupKey] = String(parsed)
}

/** 继承基准：题目级时空（缺省回退平台默认 1000ms / 256MB）。 */
const problemTime = computed(() => props.problemLimits?.timeLimitMs ?? 1000)
const problemMemory = computed(
  () => props.problemLimits?.memoryLimitKb ?? 262144,
)
/** 组级时空实际生效值（组 → 题目）。 */
function groupLimit(group: DraftGroup, kind: 'time' | 'memory'): number {
  return kind === 'time'
    ? (group.timeLimitMs ?? problemTime.value)
    : (group.memoryLimitKb ?? problemMemory.value)
}

/* ── 题目级时空行（最高层级，Subtask 列表上方；Enter/✓ 写入题目修订） ── */
const problemTimeDraft = ref(''),
  problemMemoryDraft = ref('')
function commitProblemLimits() {
  const time = parseLimitInput(asText(problemTimeDraft.value), 'time')
  const memory = parseLimitInput(asText(problemMemoryDraft.value), 'memory')
  if (time === null || memory === null) {
    notify(t('testdataWorkspace.limitRangeError'), 'error')
    return
  }
  emit('problemLimits', {
    timeLimitMs: time ?? problemTime.value,
    memoryLimitKb: memory ?? problemMemory.value,
  })
  problemTimeDraft.value = ''
  problemMemoryDraft.value = ''
}

/** 组级统一设置：写入组级时空（留空的字段不改动），组内未显式覆盖的
 * 测试点继承该值；已是题目级的继承链保持不变。 */
function applyUnified(group: DraftGroup) {
  const time = parseLimitInput(asText(unifiedTime.value[group.key]), 'time')
  const memory = parseLimitInput(
    asText(unifiedMemory.value[group.key]),
    'memory',
  )
  if (time === null || memory === null) {
    notify(t('testdataWorkspace.limitRangeError'), 'error')
    return
  }
  if (time !== undefined) group.timeLimitMs = time
  if (memory !== undefined) group.memoryLimitKb = memory
  unifiedTime.value[group.key] = ''
  unifiedMemory.value[group.key] = ''
  notify(t('testdataWorkspace.groupLimitsSaved'), 'success')
}

/* 组分数：离开输入框、Enter 或确认时写入；重复确认不会重置分数。 */
const groupScoreDraft = ref<Record<string, string>>({})
function scoreDraft(group: DraftGroup): string {
  return groupScoreDraft.value[group.key] ?? formatScoreInput(group.score)
}
function commitScore(group: DraftGroup) {
  if (!(group.key in groupScoreDraft.value)) return true
  const parsed = parseScoreInput(groupScoreDraft.value[group.key])
  if (parsed === null) {
    notify(t('testdataWorkspace.scoreFormatError'), 'error')
    return false
  }
  group.score = parsed === undefined ? 100 : parsed
  delete groupScoreDraft.value[group.key]
  return true
}
function commitScores(): boolean {
  return model.value.groups.every(commitScore)
}
defineExpose({ commitScores })
/** 组排序（窗口化卡片上浮/下调）。 */
function moveGroup(index: number, delta: -1 | 1) {
  const target = index + delta
  const groups = model.value.groups
  if (target < 0 || target >= groups.length) return
  ;[groups[index], groups[target]] = [groups[target], groups[index]]
}
/** 删除组需确认（标题栏 × → 确认对话框）。 */
const removingGroupIndex = ref(-1)
const removeGroupDialog = ref<InstanceType<typeof ConfirmDialog>>()
const removeGroupAnchor = ref<HTMLElement | null>(null)
function requestRemoveGroup(index: number, event: MouseEvent) {
  removingGroupIndex.value = index
  removeGroupAnchor.value = event.currentTarget instanceof HTMLElement
    ? event.currentTarget
    : null
}
watch(
  removingGroupIndex,
  (index) => {
    if (index >= 0) removeGroupDialog.value?.show(removeGroupAnchor.value ?? undefined)
  },
  { flush: 'post' },
)
function confirmRemoveGroup() {
  model.value.groups.splice(removingGroupIndex.value, 1)
  removingGroupIndex.value = -1
}

const originalPaths = new WeakMap<
  object,
  { input?: string; answer?: string; inputId?: string; answerId?: string }
>()

/** 某 fileId 在当前草稿中被引用的次数（输入/答案两侧合计）。 */
function countReferences(fileId: string): number {
  let count = 0
  for (const group of model.value.groups)
    for (const item of group.cases) {
      if (item.input?.fileId === fileId) count++
      if (item.expectedOutput?.fileId === fileId) count++
    }
  return count
}
async function close() {
  const item = selected.value
  if (!item || uploading.value || saving.value.has(item.key)) return
  const group = pendingGroup
  const context: CaseSaveContext = {
    slug: props.slug,
    groupName:
      group?.name ??
      model.value.groups.find((group) =>
        group.cases.some((other) => other.key === item.key),
      )?.name ??
      '',
    caseNo: caseNo.value,
  }
  saving.value = new Map(saving.value).set(item.key, group)
  try {
    if (
      !group ||
      [item.input, item.expectedOutput].some(
        (asset) => asset?.fileId || (asset?.text?.length ?? 0) > 0,
      )
    ) {
      await persistAssetText(item.input, 'input', context)
      await persistAssetText(item.expectedOutput, 'answer', context)
      if (group && model.value.groups.includes(group)) group.cases.push(item)
    }
    // Another testcase can be edited while this one waits for its file writes.
    if (selected.value?.key === item.key) {
      snapshot = undefined
      pendingGroup = undefined
      selected.value = undefined
    }
  } finally {
    const next = new Map(saving.value)
    next.delete(item.key)
    saving.value = next
  }
}
async function persistAssetText(
  asset: TestAsset | undefined,
  role: 'input' | 'answer',
  context: CaseSaveContext,
) {
  if (!asset || asset.fileId !== undefined || !asset.text) return
  if (!context.slug) return
  const prior = originalPaths.get(asset)
  const priorPath = role === 'input' ? prior?.input : prior?.answer
  const priorId = role === 'input' ? prior?.inputId : prior?.answerId
  // 多处引用同一文件时不能沿用原路径覆盖：那会分叉出同路径双记录且
  // 其他用例仍指旧 id。改为唯一自动命名；旧文件保留给其余引用。
  const shared = priorId !== undefined && countReferences(priorId) > 1
  const name = !shared
    ? (priorPath ?? autoAssetName(context.groupName, context.caseNo, role))
    : uniqueAutoName(role, context)
  const slash = name.lastIndexOf('/')
  const dir = slash >= 0 ? name.slice(0, slash) : ''
  const base = slash >= 0 ? name.slice(slash + 1) : name
  try {
    const [entry] = await problemFilesApi.upload(context.slug, [
      { file: new File([asset.text], base), dir },
    ])
    ;(asset as { fileId?: string; text?: string }).fileId = entry.id
    delete (asset as { fileId?: string; text?: string }).text
    // 旧文件已无任何引用 → 删除保持树干净（后端仍有 409 兜底）。
    if (priorId && priorId !== entry.id && countReferences(priorId) === 0) {
      try {
        await problemFilesApi.removeMany(
          context.slug,
          [priorId],
          '清理已替换的测试文件',
        )
      } catch {
        // 引用计数竞态或已删除：忽略，树会随刷新对齐。
      }
    }
    emit('fileWritten') // 宿主刷新左侧树
  } catch {
    notify(t('problemFiles.writebackFailed'), 'error')
  }
}
/** 分叉场景的唯一命名：组名-序号-短随机.in/.ans，避免与现有路径撞车。 */
function uniqueAutoName(role: 'input' | 'answer', context: CaseSaveContext) {
  const base = autoAssetName(context.groupName, context.caseNo, role)
  const slash = base.lastIndexOf('/')
  const dir = slash >= 0 ? base.slice(0, slash + 1) : ''
  const stem = slash >= 0 ? base.slice(slash + 1) : base
  const suffix = Math.random().toString(36).slice(2, 6)
  const dot = stem.lastIndexOf('.')
  const renamed =
    dot > 0
      ? `${stem.slice(0, dot)}-${suffix}${stem.slice(dot)}`
      : `${stem}-${suffix}`
  return dir + renamed
}

function editCase(group: DraftGroup, item: DraftCase) {
  caseNo.value = group.cases.findIndex((c) => c.key === item.key) + 1
  void open(item)
}

/** 放弃：新增直接丢弃；编辑还原为打开前的快照。 */
function discard() {
  if (uploading.value) return
  pendingDelete.value = null
  caseMenu.value = null
  const item = selected.value
  if (!pendingGroup && item && snapshot) {
    for (const group of model.value.groups) {
      const index = group.cases.findIndex((c) => c.key === item.key)
      if (index >= 0) {
        group.cases.splice(index, 1, snapshot)
        break
      }
    }
  }
  snapshot = undefined
  pendingGroup = undefined
  selected.value = undefined
}
function busy(value: boolean) {
  uploadCount = Math.max(0, uploadCount + (value ? 1 : -1))
  uploading.value = uploadCount > 0
  emit('busy', uploading.value)
}
/* ── 删除：行内按钮 / 右键菜单 → 行按钮下的确认气泡 ── */
function requestDeleteCase(key: string) {
  pendingDelete.value = { keys: [key], anchor: key }
}

function requestDeleteChecked(anchorKey: string) {
  const keys = [...selectedCaseKeys.value]
  if (keys.length === 0) return
  pendingDelete.value = { keys, anchor: anchorKey }
}

/** 下载若干测试点：{包名-编号}.in/.ans 打包为 {题号}-testdata.zip。 */
async function downloadCases(keys: string[]) {
  if (!props.slug || keys.length === 0) return
  const entries: import('../../file/api').DownloadEntry[] = []
  const addAsset = (
    name: string,
    asset: { fileId?: string; text?: string } | undefined,
  ) => {
    if (asset?.fileId) entries.push({ name, fileId: asset.fileId })
    else {
      const text = asset?.text ?? ''
      entries.push({
        name,
        text: text && !text.endsWith('\n') ? text + '\n' : text,
      })
    }
  }
  const used = new Map<string, number>()
  for (const group of model.value.groups) {
    for (const [index, item] of group.cases.entries()) {
      if (!keys.includes(item.key)) continue
      let stem = `${group.name}-${index + 1}`.replace(/[^A-Za-z0-9._-]+/g, '-')
      const seen = used.get(stem) ?? 0
      used.set(stem, seen + 1)
      if (seen > 0) stem = `${stem}-${seen + 1}`
      addAsset(`${stem}.in`, item.input)
      addAsset(`${stem}.ans`, item.expectedOutput)
    }
  }
  await downloadBatchFiles(entries, `${props.slug}-testdata.zip`)
}

async function menuDownloadCase() {
  const menu = caseMenu.value
  caseMenu.value = null
  if (menu) await downloadCases([menu.key])
}

async function menuDownloadChecked() {
  const menu = caseMenu.value
  caseMenu.value = null
  const keys = [...selectedCaseKeys.value]
  if (menu && keys.length > 0) await downloadCases(keys)
}

function menuDeleteThis() {
  const menu = caseMenu.value
  caseMenu.value = null
  if (menu) requestDeleteCase(menu.key)
}

function menuDeleteChecked() {
  const menu = caseMenu.value
  caseMenu.value = null
  if (menu) requestDeleteChecked(menu.key)
}

function confirmPendingDelete() {
  const pending = pendingDelete.value
  if (!pending || uploading.value) return
  deleteCases(pending.keys)
  pendingDelete.value = null
}

/** 删除若干测试点：直接从分组移除；编辑中的点被删时收起编辑器（不回存其内联文本）。 */
function deleteCases(keys: string[]) {
  const removed = new Set(keys)
  for (const group of model.value.groups)
    group.cases = group.cases.filter((item) => !removed.has(item.key))
  if (selected.value && removed.has(selected.value.key)) {
    selected.value = undefined
    snapshot = undefined
    pendingGroup = undefined
  }
  selectedCaseKeys.value = new Set(
    [...selectedCaseKeys.value].filter((key) => !removed.has(key)),
  )
}

function openCaseMenu(event: MouseEvent, key: string) {
  event.preventDefault()
  pendingDelete.value = null
  caseMenu.value = { x: event.clientX, y: event.clientY, key }
}

/** 点击菜单/气泡外部或滚动时收起浮层。 */
function onWindowMouseDown(event: MouseEvent) {
  const target = event.target
  if (!(target instanceof Element)) return
  if (caseMenu.value && !target.closest('.case-context-menu'))
    caseMenu.value = null
  if (pendingDelete.value && !target.closest('.case-delete-pop'))
    pendingDelete.value = null
}

function onWindowScrollClose() {
  caseMenu.value = null
  pendingDelete.value = null
}

watch(
  () => model.value,
  () => {
    pendingGroup = undefined
    pendingDelete.value = null
    caseMenu.value = null
    selected.value = undefined
  },
)
</script>
<template>
  <div ref="rootEl" class="workspace-editor">
    <!-- 题目统一设置栏：题目级时空（Enter/✓ 写入题目修订）+ 最右侧「启用 Subtask」 -->
    <div class="problem-limits-bar">
      <strong>{{ $t('testdataWorkspace.problemLevel') }}</strong>
      <label
        >{{ $t('testdataWorkspace.caseTime')
        }}<input
          v-model="problemTimeDraft"
          class="limit-input"
          type="text"
          inputmode="decimal"
          autocomplete="off"
          :placeholder="String(problemTime)"
          @blur="normalizeProblemLimit('time')"
          @keydown.enter.prevent="commitProblemLimits"
      /></label>
      <label
        >{{ $t('testdataWorkspace.caseMemory')
        }}<input
          v-model="problemMemoryDraft"
          class="limit-input"
          type="text"
          inputmode="decimal"
          autocomplete="off"
          :placeholder="String(problemMemory)"
          @blur="normalizeProblemLimit('memory')"
          @keydown.enter.prevent="commitProblemLimits"
      /></label>
      <button
        type="button"
        class="secondary"
        :title="$t('common.save')"
        @click="commitProblemLimits"
      >
        ✓
      </button>
      <span class="muted problem-limits-note">{{
        $t('testdataWorkspace.problemLevelHint')
      }}</span>
      <span class="muted">{{
        $t('testdataWorkspace.count', { n: total })
      }}</span>
      <label class="toolbar-field toolbar-field--check subtask-toggle"
        ><input
          :checked="model.subtaskMode"
          type="checkbox"
          @change="toggleSubtasks"
        />{{ $t('testdataWorkspace.subtasks') }}</label
      >
    </div>

    <div
      v-for="(group, index) in model.groups"
      :key="group.key"
      class="card group-card"
      :class="{ 'group-card--drop': dropHint === index }"
      :data-index="index"
      @dragover="onGroupDragOver($event, index)"
      @dragleave="onGroupDragLeave(index)"
      @drop="onGroupDrop($event, index)"
    >
      <div v-if="model.subtaskMode" class="subtask-head">
        <input
          v-model="group.name"
          class="subtask-name"
          :aria-label="$t('testdata.name')"
        />
        <input
          class="subtask-score-input"
          :value="scoreDraft(group)"
          :placeholder="$t('testdataWorkspace.scorePlaceholder')"
          :aria-label="$t('testdataWorkspace.score')"
          @input="
            groupScoreDraft[group.key] = (
              $event.target as HTMLInputElement
            ).value
          "
          @keydown.enter.prevent="commitScore(group)"
          @blur="commitScore(group)"
        />
        <button
          type="button"
          class="secondary subtask-score-commit"
          :title="$t('common.save')"
          @click="commitScore(group)"
        >
          ✓
        </button>
        <button
          type="button"
          class="secondary subtask-scoring-toggle"
          :title="
            group.scoringType === 'group_min'
              ? $t('testdataWorkspace.currentMin')
              : $t('testdataWorkspace.currentSum')
          "
          @click="
            group.scoringType =
              group.scoringType === 'group_min' ? 'sum' : 'group_min'
          "
        >
          {{ group.scoringType === 'group_min' ? 'Min' : 'Sum' }}
        </button>
        <span class="group-head-spacer" />
        <button
          type="button"
          class="secondary group-move"
          :disabled="index === 0"
          :title="$t('problemEditor.moveBranchLeft')"
          @click="moveGroup(index, -1)"
        >
          ↑
        </button>
        <button
          type="button"
          class="secondary group-move"
          :disabled="index === model.groups.length - 1"
          :title="$t('problemEditor.moveBranchRight')"
          @click="moveGroup(index, 1)"
        >
          ↓
        </button>
        <button
          type="button"
          class="secondary group-remove"
          :disabled="model.groups.length <= 1"
          :title="$t('statement.remove')"
          @click="requestRemoveGroup(index, $event)"
        >
          ×
        </button>
        <div v-if="otherGroupNames(group).length > 0" class="subtask-deps">
          <span class="subtask-deps-label">{{
            $t('testdataWorkspace.deps')
          }}</span>
          <button
            v-for="name in otherGroupNames(group)"
            :key="name"
            type="button"
            class="subtask-dep-chip"
            :class="{
              'subtask-dep-chip--on': group.dependencyGroupNames.includes(name),
            }"
            :title="$t('testdataWorkspace.depsToggle', { name })"
            @click="toggleDependency(group, name)"
          >
            {{ name }}
          </button>
        </div>
      </div>
      <div v-else class="group-plain-head">
        <input
          class="subtask-score-input"
          :value="scoreDraft(group)"
          :placeholder="$t('testdataWorkspace.scorePlaceholder')"
          :aria-label="$t('testdataWorkspace.score')"
          @input="
            groupScoreDraft[group.key] = (
              $event.target as HTMLInputElement
            ).value
          "
          @keydown.enter.prevent="commitScore(group)"
          @blur="commitScore(group)"
        />
        <button
          type="button"
          class="secondary subtask-score-commit"
          :title="$t('common.save')"
          @click="commitScore(group)"
        >
          ✓
        </button>
        <button
          type="button"
          class="secondary subtask-scoring-toggle"
          :title="
            group.scoringType === 'group_min'
              ? $t('testdataWorkspace.currentMin')
              : $t('testdataWorkspace.currentSum')
          "
          @click="
            group.scoringType =
              group.scoringType === 'group_min' ? 'sum' : 'group_min'
          "
        >
          {{ group.scoringType === 'group_min' ? 'Min' : 'Sum' }}
        </button>
        <span class="group-head-spacer" />
        <button
          type="button"
          class="secondary group-move"
          :disabled="index === 0"
          @click="moveGroup(index, -1)"
        >
          ↑
        </button>
        <button
          type="button"
          class="secondary group-move"
          :disabled="index === model.groups.length - 1"
          @click="moveGroup(index, 1)"
        >
          ↓
        </button>
        <button
          type="button"
          class="secondary group-remove"
          :disabled="model.groups.length <= 1"
          @click="requestRemoveGroup(index, $event)"
        >
          ×
        </button>
      </div>
      <!-- 紧凑表格（唯一视图）：顶部统一设置行 + 行内时空编辑 + 只读分数列 -->
      <div class="case-table">
        <div class="case-table-row case-table-row--head">
          <span
            class="case-check"
            :class="{
              'case-check--on': groupSelection.get(group.key) === true,
            }"
            role="checkbox"
            :aria-checked="groupSelection.get(group.key) ?? false"
            :aria-disabled="group.cases.length === 0"
            :tabindex="group.cases.length > 0 ? 0 : -1"
            :aria-label="$t('testdataWorkspace.selectAllCases')"
            :title="$t('testdataWorkspace.selectAllCases')"
            @click="toggleSelectGroupCases(group)"
            @keydown.space.prevent="toggleSelectGroupCases(group)"
            @keydown.enter.prevent="toggleSelectGroupCases(group)"
            >{{
              groupSelection.get(group.key) === true
                ? '☑'
                : groupSelection.get(group.key) === 'mixed'
                  ? '⊟'
                  : '☐'
            }}</span
          >
          <span>#</span>
          <span>{{ $t('testdataWorkspace.colCaseInput') }}</span>
          <span>{{ $t('testdataWorkspace.colCaseAnswer') }}</span>
          <span>{{ $t('testdataWorkspace.colTime') }}</span>
          <span>{{ $t('testdataWorkspace.colMemory') }}</span>
          <span>{{ $t('testdataWorkspace.colScore') }}</span>
        </div>
        <!-- 组级统一设置行：设置组级时空（组内未显式覆盖的测试点继承；Enter/✓ 确认） -->
        <div class="case-table-row case-table-row--unified">
          <span class="case-check" />
          <span class="muted">{{ $t('testdataWorkspace.unifiedRow') }}</span>
          <span class="case-asset" />
          <span class="case-asset" />
          <input
            v-model="unifiedTime[group.key]"
            class="cell-input"
            type="text"
            inputmode="decimal"
            autocomplete="off"
            :placeholder="
              group.timeLimitMs
                ? String(group.timeLimitMs)
                : String(problemTime)
            "
            :aria-label="$t('testdataWorkspace.caseTime')"
            @blur="normalizeUnifiedLimit(group.key, 'time')"
            @keydown.enter.prevent="applyUnified(group)"
          />
          <input
            v-model="unifiedMemory[group.key]"
            class="cell-input"
            type="text"
            inputmode="decimal"
            autocomplete="off"
            :placeholder="
              group.memoryLimitKb
                ? String(group.memoryLimitKb)
                : String(problemMemory)
            "
            :aria-label="$t('testdataWorkspace.caseMemory')"
            @blur="normalizeUnifiedLimit(group.key, 'memory')"
            @keydown.enter.prevent="applyUnified(group)"
          />
          <button
            type="button"
            class="secondary cell-commit"
            :title="$t('testdataWorkspace.batchApply')"
            @click="applyUnified(group)"
          >
            ✓
          </button>
        </div>
        <template v-for="(item, caseIndex) in group.cases" :key="item.key">
          <div
            class="case-table-row"
            :class="{
              'case-tile--drop': dropCaseHint === item.key,
              'case-table-row--selected': selectedCaseKeys.has(item.key),
            }"
            :data-key="item.key"
            @click="editCase(group, item)"
            @contextmenu.prevent="openCaseMenu($event, item.key)"
            @dragover="onCaseDragOver($event, item.key)"
            @dragleave="onCaseDragLeave(item.key)"
            @drop="onCaseDrop($event, index, caseIndex)"
          >
            <span
              class="case-check"
              :class="{ 'case-check--on': selectedCaseKeys.has(item.key) }"
              @click.stop="toggleCaseSelected(item.key, $event)"
              >{{ selectedCaseKeys.has(item.key) ? '☑' : '☐' }}</span
            >
            <span class="mono">{{ caseIndex + 1 }}</span>
            <span class="case-asset" :title="assetLabel(item.input)">{{
              assetLabel(item.input)
            }}</span>
            <span class="case-asset" :title="assetLabel(item.expectedOutput)">{{
              assetLabel(item.expectedOutput)
            }}</span>
            <!-- 组级时空（继承=浅色实际值；显式=实心）与每点分数：全部只读展示 -->
            <span
              class="cell-static"
              :class="{ 'cell-static--inherited': !group.timeLimitMs }"
              :title="
                group.timeLimitMs
                  ? $t('testdataWorkspace.groupOverride')
                  : $t('testdataWorkspace.groupInherited', {
                      value: groupLimit(group, 'time'),
                    })
              "
              >{{ groupLimit(group, 'time') }}ms</span
            >
            <span
              class="cell-static"
              :class="{ 'cell-static--inherited': !group.memoryLimitKb }"
              :title="
                group.memoryLimitKb
                  ? $t('testdataWorkspace.groupOverride')
                  : $t('testdataWorkspace.groupInherited', {
                      value: groupLimit(group, 'memory'),
                    })
              "
              >{{ Math.round(groupLimit(group, 'memory') / 1024) }}M</span
            >
            <span
              class="case-score"
              :title="
                group.scoringType === 'group_min'
                  ? $t('testdataWorkspace.minCaseScoreHint')
                  : $t('testdataWorkspace.sumAverageHint')
              "
              >{{
                formatScoreInput(
                  group.scoringType === 'group_min'
                    ? (group.score ?? 0)
                    : (group.score ?? 0) / (group.cases.length || 1),
                )
              }}</span
            >
            <!-- 行尾删除（分数右侧）：点击弹出行下确认气泡 -->
            <div class="case-row-actions">
              <button
                type="button"
                class="case-row-del"
                :title="$t('testdataWorkspace.deleteCase')"
                :disabled="uploading"
                @click.stop="requestDeleteCase(item.key)"
              >
                ✕
              </button>
              <Transition name="case-pop">
                <div
                  v-if="pendingDelete && pendingDelete.anchor === item.key"
                  class="case-delete-pop"
                  @click.stop
                >
                  <span>{{
                    pendingDelete.keys.length > 1
                      ? $t('testdataWorkspace.confirmDeleteSelected', {
                          n: pendingDelete.keys.length,
                        })
                      : $t('testdataWorkspace.confirmDeleteCase')
                  }}</span>
                  <span class="case-delete-pop-actions">
                    <button
                      type="button"
                      class="secondary case-pop-btn"
                      @click="pendingDelete = null"
                    >
                      {{ $t('common.cancel') }}
                    </button>
                    <button
                      type="button"
                      class="case-pop-btn case-pop-btn--confirm"
                      :disabled="uploading"
                      @click="confirmPendingDelete"
                    >
                      {{ $t('testdataWorkspace.confirmDeleteCaseYes') }}
                    </button>
                  </span>
                </div>
              </Transition>
            </div>
          </div>
          <!-- 行内下拉：编辑中的测试点，面板紧贴其行下方（#2 → #2 与 #3 之间） -->
          <Transition name="case-expand">
            <div
              v-if="selected && selected!.key === item.key"
              class="case-expand"
              @click.stop
            >
              <div
                class="case-expand-content"
                :inert="saving.has(selected!.key)"
                :aria-busy="saving.has(selected!.key)"
              >
                <div class="case-expand-head">
                  <strong class="mono">{{
                    $t('testdataWorkspace.caseExpanded', { n: caseNo })
                  }}</strong>
                  <span class="case-expand-actions">
                    <button
                      type="button"
                      class="case-head-btn case-head-btn--discard"
                      :disabled="uploading"
                      @click="discard"
                    >
                      {{ $t('testdata.discard') }}
                    </button>
                    <button
                      type="button"
                      class="case-head-btn case-head-btn--done"
                      :disabled="uploading"
                      @click="close"
                    >
                      {{ $t('testdata.done') }}
                    </button>
                  </span>
                </div>
                <label
                  v-if="model.typeCode === 'interactive'"
                  class="record-interaction"
                  :title="t('workspaceUpdates.recordHint')"
                >
                  <input v-model="recordInteraction" type="checkbox" />{{
                    t('workspaceUpdates.recordInteraction')
                  }}
                </label>
                <label v-if="model.typeCode === 'output_only' && selected">
                  {{ t('outputAnswers.submissionFile') }}
                  <input
                    :value="selected.config?.submissionFile ?? ''"
                    :placeholder="t('outputAnswers.defaultName')"
                    @input="
                      setSubmissionFile(
                        ($event.target as HTMLInputElement).value,
                      )
                    "
                  />
                </label>
                <div class="asset-grid">
                  <TestdataAssetEditor
                    :key="selected!.key + 'input'"
                    v-model="selected!.input"
                    :slug="slug"
                    :label="$t('testdata.caseInput')"
                    @busy="busy"
                  />
                  <TestdataAssetEditor
                    :key="selected!.key + 'output'"
                    v-model="selected!.expectedOutput"
                    :slug="slug"
                    :label="$t('testdata.caseOutput')"
                    @busy="busy"
                  />
                </div>
              </div>
              <div
                v-if="saving.has(selected!.key)"
                class="testdata-saving-overlay"
                role="status"
                :aria-label="$t('testdataWorkspace.savingCase')"
                @click.stop
                @wheel.prevent
                @touchmove.prevent
              >
                <span class="testdata-saving-spinner" aria-hidden="true" />
                <span>{{ $t('testdataWorkspace.savingCase') }}</span>
              </div>
            </div>
          </Transition>
        </template>
        <!-- 新增中的测试点（pendingGroup 尚未 push）：展开区在列表尾部 -->
        <Transition name="case-expand">
          <div
            v-if="selected && pendingGroup === group"
            class="case-expand"
            @click.stop
          >
            <div
              class="case-expand-content"
              :inert="saving.has(selected!.key)"
              :aria-busy="saving.has(selected!.key)"
            >
              <div class="case-expand-head">
                <strong class="mono">{{
                  $t('testdataWorkspace.caseExpanded', { n: caseNo })
                }}</strong>
                <span class="case-expand-actions">
                  <button
                    type="button"
                    class="case-head-btn case-head-btn--discard"
                    :disabled="uploading"
                    @click="discard"
                  >
                    {{ $t('testdata.discard') }}
                  </button>
                  <button
                    type="button"
                    class="case-head-btn case-head-btn--done"
                    :disabled="uploading"
                    @click="close"
                  >
                    {{ $t('testdata.done') }}
                  </button>
                </span>
              </div>
              <label
                v-if="model.typeCode === 'interactive'"
                class="record-interaction"
                :title="t('workspaceUpdates.recordHint')"
              >
                <input v-model="recordInteraction" type="checkbox" />{{
                  t('workspaceUpdates.recordInteraction')
                }}
              </label>
              <label v-if="model.typeCode === 'output_only' && selected">
                {{ t('outputAnswers.submissionFile') }}
                <input
                  :value="selected.config?.submissionFile ?? ''"
                  :placeholder="t('outputAnswers.defaultName')"
                  @input="
                    setSubmissionFile(($event.target as HTMLInputElement).value)
                  "
                />
              </label>
              <div class="asset-grid">
                <TestdataAssetEditor
                  :key="selected!.key + 'input'"
                  v-model="selected!.input"
                  :slug="slug"
                  :label="$t('testdata.caseInput')"
                  @busy="busy"
                />
                <TestdataAssetEditor
                  :key="selected!.key + 'output'"
                  v-model="selected!.expectedOutput"
                  :slug="slug"
                  :label="$t('testdata.caseOutput')"
                  @busy="busy"
                />
              </div>
            </div>
            <div
              v-if="saving.has(selected!.key)"
              class="testdata-saving-overlay"
              role="status"
              :aria-label="$t('testdataWorkspace.savingCase')"
              @click.stop
              @wheel.prevent
              @touchmove.prevent
            >
              <span class="testdata-saving-spinner" aria-hidden="true" />
              <span>{{ $t('testdataWorkspace.savingCase') }}</span>
            </div>
          </div>
        </Transition>
        <button
          type="button"
          class="secondary case-table-add"
          @click="addCase(group)"
        >
          +
        </button>
      </div>
    </div>
    <button
      v-if="model.subtaskMode"
      class="secondary"
      type="button"
      @click="addGroup"
    >
      + Subtask
    </button>
    <!-- 测试点行右键菜单：删除该点 / 删除勾选的多个点（确认气泡挂回对应行） -->
    <Teleport to="body">
      <Transition name="case-pop">
        <div
          v-if="caseMenu"
          class="case-context-menu"
          :style="{ left: `${caseMenu.x}px`, top: `${caseMenu.y}px` }"
          @click.stop
          @contextmenu.prevent.stop
        >
          <button
            type="button"
            class="case-menu-item"
            :disabled="uploading"
            @click="menuDownloadCase"
          >
            {{ $t('testdataWorkspace.downloadCase') }}
          </button>
          <button
            v-if="selectedCaseKeys.size > 0"
            type="button"
            class="case-menu-item"
            :disabled="uploading"
            @click="menuDownloadChecked"
          >
            {{ $t('testdataWorkspace.downloadSelectedCases') }}
          </button>
          <button
            type="button"
            class="case-menu-item"
            :disabled="uploading"
            @click="menuDeleteThis"
          >
            {{ $t('testdataWorkspace.deleteThisCase') }}
          </button>
          <button
            v-if="selectedCaseKeys.size > 0"
            type="button"
            class="case-menu-item case-menu-item--danger"
            :disabled="uploading"
            @click="menuDeleteChecked"
          >
            {{
              $t('testdataWorkspace.deleteSelectedCases', {
                n: selectedCaseKeys.size,
              })
            }}
          </button>
        </div>
      </Transition>
    </Teleport>
    <ConfirmDialog
      ref="removeGroupDialog"
      :title="$t('testdataWorkspace.removeGroupTitle')"
      :message="
        $t('testdataWorkspace.removeGroupHint', {
          count: model.groups[removingGroupIndex]?.cases.length ?? 0,
        })
      "
      danger
      @confirm="confirmRemoveGroup"
      @cancel="removingGroupIndex = -1"
    />
  </div>
</template>
<style scoped>
.testdata-saving-overlay {
  position: absolute;
  inset: 0;
  z-index: 2;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 16px;
  background: rgb(0 0 0 / 60%);
  color: #fff;
  text-shadow: 0 1px 4px #0009;
}
.case-expand-content {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.testdata-saving-spinner {
  width: 42px;
  height: 42px;
  border: 4px solid #fff4;
  border-top-color: #fff;
  border-radius: 50%;
  animation: testdata-saving-spin 0.8s linear infinite;
}
@keyframes testdata-saving-spin {
  to {
    transform: rotate(360deg);
  }
}
@media (prefers-reduced-motion: reduce) {
  .testdata-saving-spinner {
    animation: none;
  }
}
.workspace-editor,
.group-card,
.case-window {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
/* 顶部工具栏：覆盖全局 label grid / checkbox-label min-height，保证一行对齐 */
.workspace-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
}
.toolbar-field {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 0;
}
.toolbar-field--check {
  gap: 6px;
  cursor: pointer;
  user-select: none;
}
.toolbar-field--check input {
  width: 16px;
  height: 16px;
  margin: 0;
}
/* 操作留在组头，依赖独占下一行并按可用宽度换行。 */
.subtask-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}
.subtask-head > button,
.group-plain-head > button {
  flex: none;
  white-space: nowrap;
}
.subtask-name {
  flex: 1 1 140px;
  min-width: 120px;
  border: none;
  border-bottom: 2px solid var(--border);
  border-radius: 0;
  background: transparent;
  padding: 2px 4px;
  font-size: 14px;
  font-weight: 700;
}
.subtask-name:focus {
  outline: none;
  border-bottom-color: var(--primary, #2563eb);
}
.subtask-score {
  display: flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
}
.subtask-score input {
  width: 84px;
}
.subtask-scoring {
  flex: none;
}
.subtask-deps {
  display: flex;
  flex: 0 0 100%;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  min-width: 0;
  max-width: 100%;
}
.subtask-deps-label {
  font-size: 13px;
  opacity: 0.7;
  white-space: nowrap;
}
.subtask-dep-chip {
  width: auto;
  flex: none;
  max-width: 100%;
  white-space: normal;
  overflow-wrap: anywhere;
  text-align: left;
  padding: 3px 12px;
  border-radius: 999px;
  font: inherit;
  font-size: 12px;
  cursor: pointer;
  border: 1px solid color-mix(in srgb, currentColor 30%, transparent);
  background: none;
  color: inherit;
  opacity: 0.75;
}
.subtask-dep-chip--on {
  background: color-mix(in srgb, #4c6ef5 14%, transparent);
  border-color: #4c6ef5;
  color: #4c6ef5;
  opacity: 1;
  font-weight: 600;
}
.subtask-remove {
  width: auto;
  flex: none;
  white-space: nowrap;
  padding: 6px 14px;
  border-radius: 8px;
  font: inherit;
  font-size: 13px;
  cursor: pointer;
  margin-left: auto;
  border: 1px solid color-mix(in srgb, #e5484d 45%, transparent);
  background: none;
  color: #e5484d;
}
.subtask-remove:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.group-card {
  padding: 16px;
}
/* 拖入高亮 */
.group-card--drop {
  border-color: var(--primary);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--primary) 35%, transparent);
}
.case-tile--drop {
  border-color: var(--primary);
  background: color-mix(in srgb, var(--primary) 12%, var(--surface));
}
/* 紧凑测试点：只留编号的小方格（约原卡片 1/5）。 */
.group-head-spacer {
  flex: 1;
}
.subtask-score-input {
  flex: 0 0 90px;
  width: 90px;
  padding: 2px 6px;
  font-size: 12.5px;
}
.subtask-score-commit {
  padding: 2px 6px;
}
.subtask-scoring-toggle {
  font-weight: 700;
  min-width: 48px;
}
.group-move,
.group-remove {
  padding: 2px 8px;
}
.problem-limits-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 10px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface-muted, #8881);
  font-size: 12.5px;
  flex-wrap: wrap;
}
.problem-limits-bar label {
  display: flex;
  align-items: center;
  gap: 6px;
}
.problem-limits-bar .limit-input {
  width: 96px;
  padding: 2px 6px;
  font-size: 12.5px;
}
.problem-limits-note {
  font-size: 11px;
}
.subtask-toggle {
  margin-left: auto;
  white-space: nowrap;
}
/* 继承态：浅色显示实际生效值；显式覆盖为常规实心色（组级时空只读单元格）。 */
.cell-static {
  font-size: 12px;
  color: inherit;
}
.cell-static--inherited {
  color: var(--muted, #64748b);
}
.case-score {
  font-weight: 600;
}
.cell-input {
  width: 100%;
  min-width: 0;
  padding: 1px 4px;
  font-size: 12px;
}
.cell-commit {
  padding: 1px 8px;
  justify-self: end;
}
.case-table-row--unified {
  background: var(--surface-muted, #8882);
  cursor: default;
}
.toolbar-spacer {
  flex: 1;
}
.group-plain-head {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-bottom: 6px;
}
.case-expand {
  position: relative;
  margin: 4px 0;
  padding: 10px 12px;
  border: 1px solid var(--border);
  border-left: 3px solid var(--primary, #2563eb);
  border-radius: 8px;
  background: var(--surface, #fff);
  display: flex;
  flex-direction: column;
  gap: 10px;
}
/* 下拉展开/收起动画：从对应行上方淡入滑下 */
.case-expand-enter-active {
  transition:
    opacity 0.18s ease,
    transform 0.18s cubic-bezier(0.2, 0.7, 0.3, 1);
}
.case-expand-leave-active {
  transition:
    opacity 0.14s ease,
    transform 0.14s ease;
}
.case-expand-enter-from,
.case-expand-leave-to {
  opacity: 0;
  transform: translateY(-8px);
}
/* 删除确认气泡：从按钮上方淡入 */
.case-pop-enter-active {
  transition:
    opacity 0.12s ease,
    transform 0.12s ease;
}
.case-pop-leave-active {
  transition: opacity 0.1s ease;
}
.case-pop-enter-from {
  opacity: 0;
  transform: translateY(-4px);
}
.case-pop-leave-to {
  opacity: 0;
}
@media (prefers-reduced-motion: reduce) {
  .case-expand-enter-active,
  .case-expand-leave-active,
  .case-pop-enter-active,
  .case-pop-leave-active {
    transition: none;
  }
}
/* 行尾删除按钮（分数右侧）：幽灵红样式，确认气泡挂在按钮正下方 */
.case-row-actions {
  position: relative;
  display: flex;
  justify-content: flex-end;
}
.case-row-del {
  width: 24px;
  height: 22px;
  padding: 0;
  font-size: 12px;
  line-height: 1;
  color: #dc2626;
  background: transparent;
  border: 1px solid transparent;
  border-radius: 5px;
  cursor: pointer;
}
.case-row-del:hover:not(:disabled) {
  background: color-mix(in srgb, #dc2626 12%, transparent);
  border-color: color-mix(in srgb, #dc2626 45%, transparent);
}
.case-delete-pop {
  position: absolute;
  top: calc(100% + 6px);
  right: 0;
  z-index: 30;
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 190px;
  padding: 10px 12px;
  font-size: 12.5px;
  background: var(--surface, #fff);
  border: 1px solid var(--border);
  border-radius: 8px;
  box-shadow: 0 10px 28px rgb(0 0 0 / 20%);
}
.case-delete-pop-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
.case-pop-btn {
  padding: 3px 10px;
  font-size: 12px;
}
.case-pop-btn--confirm {
  color: var(--text);
}
.case-pop-btn--confirm:hover:not(:disabled),
.case-pop-btn--confirm:focus-visible:not(:disabled) {
  background: #b91c1c;
  border-color: #b91c1c;
  color: #fff;
}
.case-delete-pop-actions .secondary { color: var(--primary); }
/* 右键菜单：跟随光标的固定定位小卡片 */
.case-context-menu {
  position: fixed;
  z-index: 200;
  display: flex;
  flex-direction: column;
  min-width: 170px;
  padding: 4px;
  background: var(--surface, #fff);
  border: 1px solid var(--border);
  border-radius: 8px;
  box-shadow: 0 10px 28px rgb(0 0 0 / 22%);
}
.case-menu-item {
  padding: 6px 10px;
  font-size: 12.5px;
  text-align: left;
  background: transparent;
  border: none;
  border-radius: 5px;
  cursor: pointer;
}
.case-menu-item:hover:not(:disabled) {
  background: color-mix(in srgb, currentColor 8%, transparent);
}
.case-menu-item--danger {
  color: #dc2626;
}
.case-menu-item--danger:hover:not(:disabled) {
  background: color-mix(in srgb, #dc2626 12%, transparent);
}
.case-expand-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.case-expand-actions {
  display: flex;
  gap: 8px;
}
.case-table {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 12.5px;
}
.case-table-row {
  display: grid;
  grid-template-columns:
    26px 30px minmax(90px, 1.4fr) minmax(90px, 1.4fr)
    64px 56px 64px 40px;
  gap: 6px;
  align-items: center;
  padding: 3px 6px;
  border-radius: 6px;
  cursor: pointer;
  min-width: 0;
}
.case-table-row:hover {
  background: var(--surface-muted, #8881);
}
.case-table-row--head {
  font-size: 11px;
  opacity: 0.65;
  cursor: default;
}
.case-table-row--selected {
  background: color-mix(in srgb, #4c6ef5 16%, transparent);
}
.case-asset {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}
.case-check {
  cursor: pointer;
  user-select: none;
}
.case-check[aria-disabled='true'] {
  cursor: default;
  opacity: 0.45;
}
.case-table-add {
  align-self: flex-start;
}
.case-limit-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
  gap: 10px;
}
.case-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(44px, 1fr));
  gap: 5px;
}
.case-tile {
  background: var(--surface);
  color: var(--text);
  border: 1px solid var(--border);
  border-radius: 6px;
  cursor: pointer;
  transition:
    background 120ms ease,
    border-color 120ms ease;

  display: flex;
  align-items: center;
  justify-content: center;
  aspect-ratio: 1 / 1;
  padding: 2px;
  font-size: 12.5px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.case-tile:hover {
  background: color-mix(in srgb, var(--text) 5%, var(--surface));
  border-color: var(--primary);
}
.case-dialog {
  width: min(1000px, 94vw);
  max-height: 90vh;
  overflow: auto;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface, #fff);
  color: var(--text, #222);
  padding: 24px;
}
.case-dialog::backdrop {
  background: #0007;
}
.case-window-head {
  position: sticky;
  top: -24px; /* 抵消 dialog padding，滚动时头部分隔线贴住顶部 */
  z-index: 1;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin: -24px -24px 0;
  padding: 14px 24px;
  background: var(--surface, #fff);
  border-bottom: 1px solid var(--border);
}
.case-window-head h2 {
  margin: 0;
  font-size: 16px;
}
.case-window-actions {
  display: inline-flex;
  gap: 8px;
}
/* 紧凑按钮：显式收缩宽度，避免继承通栏按钮样式被拉长 */
.case-head-btn {
  width: auto;
  flex: none;
  padding: 6px 18px;
  border-radius: 8px;
  font: inherit;
  font-size: 13px;
  cursor: pointer;
  border: 1px solid transparent;
}
.case-head-btn--discard {
  background: none;
  color: inherit;
  opacity: 0.75;
  border-color: color-mix(in srgb, currentColor 25%, transparent);
}
.case-head-btn--discard:hover:not(:disabled) {
  opacity: 1;
}
.case-head-btn--done {
  color: #fff;
  background: #4c6ef5;
}
.case-head-btn--done:hover:not(:disabled) {
  background: #3b5bdb;
}
.case-head-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.asset-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 20px;
}
.import-files {
  font-size: 13px;
}
@media (max-width: 650px) {
  .asset-grid {
    grid-template-columns: 1fr;
  }
}
.record-interaction {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 0 12px;
}
</style>
