<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { isAxiosError } from 'axios'
import ConfirmDialog from '../../../shared/components/ConfirmDialog.vue'
import IconButton from '../../../shared/components/IconButton.vue'
import { useI18n } from 'vue-i18n'
import { notify } from '../../../shared/notifications/notifications'
import {
  createIdempotencyKey,
  getApiErrorMessage,
} from '../../../shared/api/http'
import ContextMenu, {
  type ContextMenuItem,
} from '../../../shared/components/ContextMenu.vue'
import FileUploadField from '../../file/FileUploadField.vue'
import { uploadBatches } from '../../file/upload-queue'
import {
  createProblemFilesApi,
  type ProblemFileEntry,
} from '../problem-files-api'
import { useProblemEditorSession } from '../editor-session'
import { buildImportPlan, type ImportPlan } from '../problem-package'
import {
  buildTree,
  selectNodes,
  sortedNodes,
  visibleTreeNodes,
  type TreeNode,
} from '../file-tree'
import FileTreeNode from './FileTreeNode.vue'
import ProblemFileHistoryDialog from './ProblemFileHistoryDialog.vue'

/**
 * 题目文件管理（LOJ 风格文件空间）：
 * - 双视图：树 ↔ 紧凑列表（Explorer 风格：面包屑 + 当前目录行）；
 * - 操作集中在右键菜单：上传（多选/文件夹，走统一上传控件）、新建目录
 *   （.keep 占位）、重命名/移动（对话框）、删除（引用检查）、解压缩、
 *   查看引用；
 * - 引用徽标：被测试点引用的文件行显示次数（一个文件可被多处引用）；
 * - 勾选后：①「导成测试数据」格式识别导入，②指针拖拽到右侧组装测试点。
 */
const problemFilesApi = createProblemFilesApi(useProblemEditorSession())
const props = defineProps<{
  slug: string
  /** 当前题目类型（交互库菜单仅交互/通信题显示）。 */
  problemType?: string
  /** fileId → 引用列表（宿主按当前草稿计算）。 */
  references?: Record<
    string,
    Array<{ source: string; group: string; caseNo: number; role: string }>
  >
}>()
const emit = defineEmits<{
  imported: [plan: ImportPlan]
  /** 右键「设为交互库 / 前置 / 后置代码」：交宿主写入评测配置草稿。 */
  setJudgeAsset: [
    role:
      'interactor' | 'checker' | 'header' | 'harness' | 'prepend' | 'append',
    file: { id: string; path: string },
  ]
}>()
const { t } = useI18n()

const historyOpen = ref(false)
const files = ref<ProblemFileEntry[]>([])
const isLoading = ref(false)
const errorMessage = ref('')
const selected = ref<Set<string>>(new Set())
const selectionAnchor = ref<string | null>(null)
const uploading = ref(false)
const importing = ref(false)
/** 展开的目录路径集合。 */
const expanded = ref<Set<string>>(new Set())
/** 上传目标目录（'' = 根）；列表视图下同时是浏览位置。 */
const currentDir = ref('')

/* ── 视图：树 / 紧凑列表 ── */
const VIEW_KEY = 'oj.problemFiles.view'
const view = ref<'tree' | 'list'>(
  localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'tree',
)
function setView(next: 'tree' | 'list') {
  view.value = next
  localStorage.setItem(VIEW_KEY, next)
}

/** .keep 占位：树构建保留（支撑空目录），列表/勾选隐藏。 */
const visibleFiles = computed(() => files.value)
const referenceCounts = computed<Record<string, number>>(() => {
  const counts: Record<string, number> = {}
  for (const [id, refs] of Object.entries(props.references ?? {}))
    counts[id] = refs.length
  return counts
})

const treeFiles = computed(() =>
  visibleFiles.value.map((f) => ({ id: f.id, path: f.path, size: f.size })),
)
const root = computed(() => buildTree(treeFiles.value))
const selectedFiles = computed(() =>
  treeFiles.value.filter(
    (f) =>
      selected.value.has(f.id) &&
      !f.path.endsWith('/.keep') &&
      f.path !== '.keep',
  ),
)

/** 列表视图：当前目录的直接子项（目录在前）。 */
const listNodes = computed(() => {
  let node = root.value
  for (const segment of currentDir.value.split('/').filter(Boolean)) {
    const child = node.children.get(segment)
    if (!child || child.file) return []
    node = child
  }
  return sortedNodes(node).filter(
    (child) => !child.file || child.name !== '.keep',
  )
})
const selectionRows = computed(() =>
  view.value === 'tree'
    ? visibleTreeNodes(root.value, expanded.value)
    : listNodes.value,
)
const fileDetails = computed(
  () => new Map(files.value.map((file) => [file.id, file])),
)

function nodeSelected(node: TreeNode) {
  if (node.file) return selected.value.has(node.file.id)
  const ids = files.value.filter(
    (file) =>
      file.path.startsWith(node.path + '/') && !file.path.endsWith('/.keep'),
  )
  return ids.length > 0 && ids.every((file) => selected.value.has(file.id))
}
function formatSize(bytes: number) {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} M`
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} K`
  return `${bytes} B`
}
const breadcrumbs = computed(() => {
  const parts: Array<{ name: string; path: string }> = [
    { name: t('problemFiles.rootDir'), path: '' },
  ]
  let acc = ''
  for (const segment of currentDir.value.split('/').filter(Boolean)) {
    acc = acc ? `${acc}/${segment}` : segment
    parts.push({ name: segment, path: acc })
  }
  return parts
})

async function load() {
  isLoading.value = true
  errorMessage.value = ''
  try {
    files.value = (await problemFilesApi.list(props.slug)).items
    const ids = new Set(files.value.map((file) => file.id))
    selected.value = new Set([...selected.value].filter((id) => ids.has(id)))
  } catch (error) {
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    isLoading.value = false
  }
}

function toggleDir(path: string) {
  const next = new Set(expanded.value)
  if (next.has(path)) next.delete(path)
  else next.add(path)
  expanded.value = next
}

function selectNode(node: TreeNode, event: MouseEvent | KeyboardEvent) {
  if (suppressClick) return
  const next = selectNodes(
    selected.value,
    selectionAnchor.value,
    node,
    selectionRows.value,
    event,
  )
  selected.value = next.selected
  selectionAnchor.value = next.anchor
}

/** 上传后自动展开目标路径的各级目录。 */
function expandTo(path: string) {
  const segments = path.split('/')
  for (let i = 1; i < segments.length; i++)
    expanded.value.add(segments.slice(0, i).join('/'))
  expanded.value = new Set(expanded.value)
}

async function uploadFiles(payload: Array<{ file: File; dir: string }>) {
  if (!payload.length || uploading.value) return
  uploading.value = true
  errorMessage.value = ''
  try {
    const uploaded = []
    const operationId = createIdempotencyKey()
    for (const batch of uploadBatches(payload, (item) => item.file)) {
      const entries = await problemFilesApi.upload(
        props.slug,
        batch,
        undefined,
        operationId,
      )
      uploaded.push(...entries)
      for (const entry of entries) expandTo(entry.path)
    }
    notify(t('problemFiles.uploaded', { count: uploaded.length }), 'success')
  } catch (error) {
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    await load()
    uploading.value = false
  }
}

/** 一次批量操作结束后只刷新一次列表。 */
async function onUploaded(entries: Array<{ id: string; path?: string }>) {
  await load()
  for (const entry of entries) {
    const path = entry.path ?? files.value.find((f) => f.id === entry.id)?.path
    if (path) expandTo(path)
  }
}

/** 文件夹拖放上传：webkitGetAsEntry 递归保留相对路径。 */
async function onDrop(event: DragEvent) {
  const items = [...(event.dataTransfer?.items ?? [])]
  event.preventDefault()
  const payload: Array<{ file: File; dir: string }> = []
  const base = currentDir.value ? currentDir.value + '/' : ''
  const entries = items
    .map((item) => item.webkitGetAsEntry?.())
    .filter((entry): entry is FileSystemEntry => Boolean(entry))
  for (const entry of entries) await walkEntry(entry, base, payload)
  if (entries.length === 0)
    for (const file of event.dataTransfer?.files ?? [])
      payload.push({ file, dir: base.replace(/\/$/, '') })
  await uploadFiles(payload)
}
async function walkEntry(
  entry: FileSystemEntry,
  prefix: string,
  payload: Array<{ file: File; dir: string }>,
) {
  if (entry.isFile) {
    const file = await new Promise<File | null>((resolve) =>
      (entry as FileSystemFileEntry).file(
        (f) => resolve(f),
        () => resolve(null),
      ),
    )
    if (file) payload.push({ file, dir: prefix.replace(/\/$/, '') })
    return
  }
  expanded.value.add(prefix.replace(/\/$/, ''))
  const reader = (entry as FileSystemDirectoryEntry).createReader()
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((resolve) =>
      reader.readEntries(
        (list) => resolve(list),
        () => resolve([]),
      ),
    )
    if (batch.length === 0) break
    for (const child of batch)
      await walkEntry(child, prefix + entry.name + '/', payload)
  }
}
function onDragover(event: DragEvent) {
  if (event.dataTransfer?.types.includes('Files')) event.preventDefault()
}

/* ── 右键菜单 ── */
const menu = ref<InstanceType<typeof ContextMenu>>()
type MenuTarget =
  | { kind: 'background' }
  | { kind: 'file'; id: string; path: string }
  | { kind: 'dir'; path: string }
let menuTarget: MenuTarget = { kind: 'background' }

const ARCHIVE_PATTERN = /\.(zip|tar|tgz|tar\.gz|txz|tar\.xz|7z|rar)$/i

function emitSetAsset(
  role: 'interactor' | 'checker' | 'header' | 'harness' | 'prepend' | 'append',
  target: { id: string; path: string },
) {
  emit('setJudgeAsset', role, { id: target.id, path: target.path })
}

function openMenu(event: MouseEvent, target: MenuTarget) {
  menuTarget = target
  const items: ContextMenuItem[] = []
  const selectedCount = selectedFiles.value.length
  if (target.kind === 'background') {
    items.push(
      { key: 'upload', label: t('problemFiles.menuUpload'), icon: '⬆' },
      { key: 'mkdir', label: t('problemFiles.menuMkdir'), icon: '＋' },
      {
        key: 'import',
        label: t('problemFiles.importSelected', {
          count: selectedFiles.value.length,
        }),
        icon: '⚙',
        disabled: selectedFiles.value.length === 0,
      },
    )
  } else if (target.kind === 'file') {
    const isSource = /\.(c|cc|cpp|cxx|hpp|hxx|h|txt)$/i.test(target.path)
    const interactive =
      props.problemType === 'interactive' ||
      props.problemType === 'communication'
    items.push(
      ...(isSource
        ? [
            ...(interactive
              ? [
                  {
                    key: 'set-interactor',
                    label: t('problemFiles.menuSetInteractor'),
                    icon: '🧩',
                  },
                ]
              : []),
            ...(props.problemType === 'traditional' ||
            props.problemType === 'output_only'
              ? [
                  {
                    key: 'set-checker',
                    label: t('problemFiles.menuSetChecker'),
                    icon: '✓',
                  },
                ]
              : []),
            ...(props.problemType !== 'output_only'
              ? [
                  {
                    key: 'set-header',
                    label: t('problemFiles.menuSetHeader'),
                    icon: '#',
                  },
                ]
              : []),
            ...(props.problemType === 'communication'
              ? [
                  {
                    key: 'set-harness',
                    label: t('problemFiles.menuSetHarness'),
                    icon: '⚙',
                  },
                ]
              : []),
            ...(props.problemType !== 'output_only'
              ? [
                  {
                    key: 'set-prepend',
                    label: t('problemFiles.menuSetPrepend'),
                    icon: '⬅',
                  },
                  {
                    key: 'set-append',
                    label: t('problemFiles.menuSetAppend'),
                    icon: '➡',
                  },
                ]
              : []),
          ]
        : []),
      { key: 'rename', label: t('problemFiles.menuRename'), icon: '✎' },
      {
        key: 'extract',
        label: t('problemFiles.menuExtract'),
        icon: '🗜',
        disabled: !ARCHIVE_PATTERN.test(target.path),
      },
      {
        key: 'references',
        label: t('problemFiles.menuReferences', {
          count: referenceCounts.value[target.id] ?? 0,
        }),
        icon: '🔗',
      },
      {
        key: 'delete',
        label:
          selected.value.has(target.id) && selectedCount > 1
            ? t('problemFiles.deleteSelected', { count: selectedCount })
            : t('common.delete'),
        icon: '🗑',
        danger: true,
        disabled: deleting.value,
      },
    )
  } else {
    items.push(
      { key: 'enter', label: t('problemFiles.menuEnter'), icon: '→' },
      { key: 'setdir', label: t('problemFiles.setUploadDir'), icon: '⬆' },
      { key: 'rename-dir', label: t('problemFiles.menuRename'), icon: '✎' },
      {
        key: 'delete-dir',
        disabled: deleting.value,
        label: t('problemFiles.menuDeleteDir'),
        icon: '🗑',
        danger: true,
      },
    )
  }
  if (target.kind !== 'file' && selectedCount > 0)
    items.push({
      key: 'delete-selected',
      label: t('problemFiles.deleteSelected', { count: selectedCount }),
      icon: '🗑',
      danger: true,
      disabled: deleting.value,
    })
  menu.value?.open(event.clientX, event.clientY, items)
}

async function onMenuSelect(key: string) {
  const target = menuTarget
  if (key === 'upload') {
    // 打开统一上传控件（控件常驻，聚焦其文件选择）。
    uploadPicker.value?.openPicker()
    return
  }
  if (key === 'mkdir') {
    mkdirOpen.value = true
    mkdirName.value = ''
    return
  }
  if (key === 'import') return void importSelected()
  if (key === 'delete-selected')
    return requestDelete(selectedFiles.value.map((file) => file.id))
  if (target.kind === 'file') {
    if (key === 'set-interactor') return emitSetAsset('interactor', target)
    if (key === 'set-checker') return emitSetAsset('checker', target)
    if (key === 'set-header') return emitSetAsset('header', target)
    if (key === 'set-harness') return emitSetAsset('harness', target)
    if (key === 'set-prepend') return emitSetAsset('prepend', target)
    if (key === 'set-append') return emitSetAsset('append', target)
    if (key === 'rename') return askRename(target.path, target.id)
    if (key === 'extract') return void extract(target.id)
    if (key === 'references') return showReferences(target.id, target.path)
    if (key === 'delete')
      return requestDelete(
        selected.value.has(target.id) && selectedFiles.value.length > 1
          ? selectedFiles.value.map((file) => file.id)
          : [target.id],
      )
  }
  if (target.kind === 'dir') {
    if (key === 'enter') {
      if (view.value === 'list') currentDir.value = target.path
      else toggleDir(target.path)
      return
    }
    if (key === 'setdir') {
      currentDir.value = target.path
      if (view.value === 'tree') expandTo(target.path + '/x')
      return
    }
    if (key === 'rename-dir') return askRename(target.path, '')
    if (key === 'delete-dir')
      return requestDelete(
        files.value
          .filter(
            (file) =>
              file.path === target.path ||
              file.path.startsWith(target.path + '/'),
          )
          .map((file) => file.id),
        target.path,
      )
  }
}

/* ── 新建目录（.keep 占位，UI 隐藏） ── */
const mkdirOpen = ref(false),
  mkdirName = ref('')
async function commitMkdir() {
  const name = mkdirName.value.trim().replace(/^\/+|\/+$/g, '')
  mkdirOpen.value = false
  if (!name || name.includes('..')) return
  const dir = [currentDir.value, name].filter(Boolean).join('/')
  try {
    await problemFilesApi.upload(props.slug, [
      { file: new File([''], '.keep'), dir },
    ])
    await load()
    expandTo(dir + '/.keep')
    notify(t('problemFiles.mkdirDone', { dir }), 'success')
  } catch (error) {
    notify(getApiErrorMessage(error), 'error')
  }
}

/* ── 重命名 / 移动（文件：单条 PATCH；目录：整树搬移） ── */
const renameOpen = ref(false),
  renamePath = ref(''),
  renameId = ref(''),
  renamePathOriginal = ref('')
function askRename(path: string, id: string) {
  renamePathOriginal.value = path
  renamePath.value = path
  renameId.value = id
  renameOpen.value = true
}
async function commitRename() {
  const target = renamePath.value.trim().replace(/^\/+|\/+$/g, '')
  const source = renameId.value
  renameOpen.value = false
  if (!target) return
  try {
    if (source) {
      await problemFilesApi.moveMany(props.slug, [
        { fileId: source, path: target },
      ])
    } else {
      // 目录重命名 = 前缀替换搬移其下全部文件。
      const from = renamePathOriginal.value
      if (!from || from === target) return
      const under = files.value.filter(
        (f) => f.path === from || f.path.startsWith(from + '/'),
      )
      await problemFilesApi.moveMany(
        props.slug,
        under.map((file) => ({
          fileId: file.id,
          path: target + file.path.slice(from.length),
        })),
      )
    }
    await load()
    expandTo(target + '/x')
  } catch (error) {
    notify(getApiErrorMessage(error), 'error')
  }
}
/* ── 删除：一次确认、一次请求；失败保留选择，绝不退回逐文件重试 ── */
const deleting = ref(false)
const deleteDialog = ref<InstanceType<typeof ConfirmDialog>>()
const pendingDelete = ref<{
  slug: string
  ids: string[]
  directory?: string
} | null>(null)
function requestDelete(ids: string[], directory?: string) {
  if (deleting.value || ids.length === 0) return
  const unique = [...new Set(ids)]
  if (unique.length > 10000) {
    notify(t('problemFiles.deleteTooMany'), 'error')
    return
  }
  pendingDelete.value = { slug: props.slug, ids: unique, directory }
  deleteDialog.value?.show()
}
async function confirmDelete() {
  const pending = pendingDelete.value
  pendingDelete.value = null
  if (!pending || pending.slug !== props.slug || deleting.value) return
  deleting.value = true
  try {
    const result = await problemFilesApi.removeMany(
      pending.slug,
      pending.ids,
      t('problemFiles.deleteReason'),
    )
    if (props.slug !== pending.slug) return
    const removed = new Set(result.fileIds)
    files.value = files.value.filter((file) => !removed.has(file.id))
    selected.value = new Set(
      [...selected.value].filter((id) => !removed.has(id)),
    )
    selectionAnchor.value = null
    if (
      pending.directory &&
      (currentDir.value === pending.directory ||
        currentDir.value.startsWith(pending.directory + '/'))
    ) {
      currentDir.value = pending.directory.split('/').slice(0, -1).join('/')
    }
    notify(t('problemFiles.deleted', { count: result.count }), 'success')
  } catch (error) {
    const inUse =
      isAxiosError(error) && error.response?.data?.error?.code === 'file_in_use'
    const blockedIds = new Set(
      inUse
        ? Object.keys(error.response?.data?.error?.details?.files ?? {})
        : [],
    )
    const blockedPaths = files.value
      .filter((file) => blockedIds.has(file.id))
      .slice(0, 5)
      .map((file) => file.path)
      .join(', ')
    notify(
      inUse
        ? t('problemFiles.deleteInUse', { files: blockedPaths })
        : getApiErrorMessage(error),
      'error',
    )
  } finally {
    deleting.value = false
  }
}

/* ── 解压缩 ── */
const extracting = ref(false)
async function extract(id: string) {
  if (extracting.value) return
  extracting.value = true
  try {
    const result = await problemFilesApi.extract(props.slug, id)
    await load()
    notify(
      t('problemFiles.extracted', {
        count: result.items.length,
        skipped: result.skipped,
      }),
      'success',
    )
  } catch (error) {
    notify(getApiErrorMessage(error), 'error')
  } finally {
    extracting.value = false
  }
}

/* ── 查看引用 ── */
const refsOpen = ref(false),
  refsPath = ref(''),
  refsList = ref<
    Array<{ source: string; group: string; caseNo: number; role: string }>
  >([])
function showReferences(id: string, path: string) {
  refsPath.value = path
  refsList.value = props.references?.[id] ?? []
  refsOpen.value = true
}

/** 勾选文件 → 包格式识别 → 交回宿主生成测试数据草稿。 */
async function importSelected() {
  if (importing.value || selectedFiles.value.length === 0) return
  importing.value = true
  errorMessage.value = ''
  try {
    const byPath = new Map(files.value.map((f) => [f.path, f]))
    const loader = async (name: string) => {
      const file =
        byPath.get(name) ??
        [...byPath.values()].find(
          (f) =>
            f.path.replace(/^.*\//, '') === name || f.path.endsWith('/' + name),
        )
      return file ? problemFilesApi.text(props.slug, file.id) : null
    }
    const mapped = selectedFiles.value.map((f) => ({ ...f, name: f.path }))
    const plan = await buildImportPlan(mapped, loader)
    if (plan.groups.every((g) => g.cases.length === 0)) {
      errorMessage.value = t('problemFiles.noPairs')
      return
    }
    emit('imported', plan)
    notify(
      t('problemFiles.imported', {
        format: plan.format,
        cases: plan.groups.reduce((n, g) => n + g.cases.length, 0),
      }),
      'success',
    )
  } catch (error) {
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    importing.value = false
  }
}

/* ── 拖拽源：pointer 拖拽（页面可滚动），勾选文件按下即拖。 ── */
const dragging = ref(false)
const ghostStyle = ref<{ left: string; top: string } | null>(null)
let dragPointer = -1
let dragStart: { x: number; y: number; node: TreeNode } | null = null
let suppressClick = false

function startDrag(event: PointerEvent) {
  if (event.button !== 0 || event.shiftKey || event.ctrlKey || event.metaKey)
    return
  if ((event.target as HTMLElement).closest('input, button')) return
  const path = (event.target as HTMLElement).closest<HTMLElement>(
    '[data-file-path]',
  )?.dataset.filePath
  const node = selectionRows.value.find((row) => row.path === path)
  if (!node) return
  dragPointer = event.pointerId
  dragStart = { x: event.clientX, y: event.clientY, node }
  window.addEventListener('pointermove', onDragMove)
  window.addEventListener('pointerup', onDragUp)
  window.addEventListener('pointercancel', onDragUp)
}
function onDragMove(event: PointerEvent) {
  if (event.pointerId !== dragPointer || !dragStart) return
  if (!dragging.value) {
    if (
      Math.hypot(event.clientX - dragStart.x, event.clientY - dragStart.y) < 5
    )
      return
    if (!nodeSelected(dragStart.node)) selectNode(dragStart.node, event)
    if (selectedFiles.value.length === 0) return
    dragging.value = true
  }
  moveGhost(event)
}
function moveGhost(event: PointerEvent) {
  ghostStyle.value = {
    left: `${event.clientX + 12}px`,
    top: `${event.clientY + 12}px`,
  }
}
function onDragUp() {
  if (dragging.value) {
    suppressClick = true
    setTimeout(() => {
      suppressClick = false
    }, 0)
  }
  dragging.value = false
  ghostStyle.value = null
  dragPointer = -1
  dragStart = null
  window.removeEventListener('pointermove', onDragMove)
  window.removeEventListener('pointerup', onDragUp)
  window.removeEventListener('pointercancel', onDragUp)
}
/** 供右侧放置目标查询：当前是否处于文件托拽中。 */
function isDragging() {
  return dragging.value
}

onMounted(load)
watch(
  () => props.slug,
  () => {
    pendingDelete.value = null
    historyOpen.value = false
    selected.value = new Set()
    selectionAnchor.value = null
    currentDir.value = ''
    expanded.value = new Set()
    void load()
  },
)
watch([view, currentDir], () => {
  selectionAnchor.value = null
})
onBeforeUnmount(onDragUp)

function reload() {
  void load()
}

const uploadPicker = ref<InstanceType<typeof FileUploadField>>()

defineExpose({ isDragging, selectedFiles, files, reload })
</script>

<template>
  <aside
    class="problem-files-panel"
    @dragover="onDragover"
    @drop="onDrop"
    @contextmenu.prevent="openMenu($event, { kind: 'background' })"
  >
    <div class="problem-files-head">
      <h3>{{ $t('problemFiles.title') }}</h3>
      <div class="problem-files-views">
        <button
          type="button"
          class="small-button"
          :class="{ active: view === 'tree' }"
          :title="$t('problemFiles.viewTree')"
          @click="setView('tree')"
        >
          🌳
        </button>
        <button
          type="button"
          class="small-button"
          :class="{ active: view === 'list' }"
          :title="$t('problemFiles.viewList')"
          @click="setView('list')"
        >
          ☰
        </button>
      </div>
    </div>

    <button class="secondary" type="button" @click="historyOpen = true">
      {{ t('fileHistory.title') }}
    </button>
    <ProblemFileHistoryDialog
      :open="historyOpen"
      :slug="slug"
      @close="historyOpen = false"
    />
    <FileUploadField
      ref="uploadPicker"
      target="problem-files"
      :problem-slug="slug"
      :upload-dir="currentDir"
      multiple
      :button-label="$t('problemFiles.upload')"
      @completed="onUploaded"
    />

    <p class="muted problem-files-dir">
      {{
        currentDir
          ? $t('problemFiles.currentDir', { dir: currentDir })
          : $t('problemFiles.rootDir')
      }}
    </p>

    <p v-if="errorMessage" class="problem-files-error" role="alert">
      {{ errorMessage }}
    </p>

    <div v-if="isLoading" class="muted">
      {{ $t('common.loading') }}
    </div>

    <!-- 树视图 -->
    <ul
      v-else-if="view === 'tree' && visibleFiles.length"
      class="problem-files-tree"
      @pointerdown="startDrag"
    >
      <FileTreeNode
        v-for="node in sortedNodes(root)"
        :key="node.path"
        :node="node"
        :depth="0"
        :selected="selected"
        :expanded="expanded"
        :reference-counts="referenceCounts"
        @toggle-dir="toggleDir"
        @select="selectNode"
        @contextmenu="
          (event: MouseEvent, node: TreeNode) =>
            openMenu(
              event,
              node.file
                ? { kind: 'file', id: node.file.id, path: node.file.path }
                : { kind: 'dir', path: node.path },
            )
        "
      />
    </ul>

    <!-- 紧凑列表视图（Explorer 风格） -->
    <div
      v-else-if="view === 'list' && visibleFiles.length"
      class="problem-files-list"
      @pointerdown="startDrag"
    >
      <nav class="files-breadcrumb" :aria-label="$t('problemFiles.breadcrumb')">
        <template v-for="(crumb, index) in breadcrumbs" :key="crumb.path">
          <span v-if="index > 0" class="muted">/</span>
          <button
            type="button"
            class="crumb"
            :class="{ 'crumb--current': index === breadcrumbs.length - 1 }"
            @click="currentDir = crumb.path"
          >
            {{ crumb.name }}
          </button>
        </template>
      </nav>
      <div class="files-table">
        <div class="files-row files-row--head">
          <span>{{ $t('problemFiles.colName') }}</span>
          <span>{{ $t('problemFiles.colSize') }}</span>
          <span>{{ $t('problemFiles.colModified') }}</span>
          <span>{{ $t('problemFiles.colRefs') }}</span>
        </div>
        <button
          v-if="currentDir"
          type="button"
          class="files-row"
          @click="
            currentDir = currentDir.includes('/')
              ? currentDir.slice(0, currentDir.lastIndexOf('/'))
              : ''
          "
        >
          <span class="file-name">📁 ..</span>
          <span class="muted" />
          <span class="muted" />
          <span class="muted" />
        </button>
        <div
          v-for="node in listNodes"
          :key="node.path"
          class="files-row"
          :class="{ 'files-row--selected': nodeSelected(node) }"
          :data-file-path="node.path"
          :data-file-kind="node.file ? 'file' : 'dir'"
          role="button"
          tabindex="0"
          :aria-pressed="nodeSelected(node)"
          :title="node.path"
          @click="selectNode(node, $event)"
          @keydown.space.prevent="selectNode(node, $event)"
          @keydown.enter.prevent="
            node.file ? selectNode(node, $event) : (currentDir = node.path)
          "
          @dblclick="
            node.file
              ? showReferences(node.file.id, node.path)
              : (currentDir = node.path)
          "
          @contextmenu.prevent.stop="
            openMenu(
              $event,
              node.file
                ? { kind: 'file', id: node.file.id, path: node.path }
                : { kind: 'dir', path: node.path },
            )
          "
        >
          <span class="file-name"
            >{{ node.file ? '📄' : '📁' }} {{ node.name }}</span
          >
          <span class="muted">{{
            node.file ? formatSize(node.file.size) : ''
          }}</span>
          <span class="muted">{{
            node.file
              ? new Date(
                  fileDetails.get(node.file.id)!.createdAt,
                ).toLocaleDateString()
              : ''
          }}</span>
          <span
            v-if="node.file && referenceCounts[node.file.id]"
            class="tree-ref"
            >{{ referenceCounts[node.file.id] }}</span
          >
          <span v-else class="muted" />
        </div>
      </div>
    </div>

    <p v-else class="muted problem-files-empty">
      {{ $t('problemFiles.empty') }}
    </p>

    <button
      type="button"
      class="primary problem-files-import"
      :disabled="importing || selectedFiles.length === 0"
      @click="importSelected"
    >
      {{
        importing
          ? $t('common.loading')
          : $t('problemFiles.importSelected', { count: selectedFiles.length })
      }}
    </button>
    <button
      type="button"
      class="danger problem-files-delete"
      :disabled="deleting || selectedFiles.length === 0"
      @click="requestDelete(selectedFiles.map((file) => file.id))"
    >
      {{
        deleting
          ? $t('common.loading')
          : $t('problemFiles.deleteSelected', { count: selectedFiles.length })
      }}
    </button>
    <ConfirmDialog
      ref="deleteDialog"
      :title="$t('common.delete')"
      :message="
        $t('problemFiles.confirmDelete', {
          count: pendingDelete?.ids.length ?? 0,
        })
      "
      :confirm-label="$t('common.delete')"
      danger
      @confirm="confirmDelete"
      @cancel="pendingDelete = null"
    />
    <p class="muted problem-files-hint">
      {{ $t('problemFiles.dragHint') }}
    </p>

    <ContextMenu ref="menu" @select="onMenuSelect" />

    <!-- 新建目录 -->
    <dialog
      v-if="mkdirOpen"
      open
      class="files-dialog"
      @close="mkdirOpen = false"
    >
      <form @submit.prevent="commitMkdir">
        <h3>{{ $t('problemFiles.menuMkdir') }}</h3>
        <label>
          {{ $t('problemFiles.dirname') }}
          <input v-model="mkdirName" maxlength="200" autofocus />
        </label>
        <div class="files-dialog-actions">
          <button type="button" class="secondary" @click="mkdirOpen = false">
            {{ $t('common.cancel') }}
          </button>
          <button type="submit" class="primary" :disabled="!mkdirName.trim()">
            {{ $t('common.create') }}
          </button>
        </div>
      </form>
    </dialog>

    <!-- 重命名 / 移动 -->
    <dialog
      v-if="renameOpen"
      open
      class="files-dialog"
      @close="renameOpen = false"
    >
      <form @submit.prevent="commitRename">
        <h3>{{ $t('problemFiles.menuRename') }}</h3>
        <label>
          {{ $t('problemFiles.newPath') }}
          <input v-model="renamePath" maxlength="512" autofocus />
        </label>
        <div class="files-dialog-actions">
          <button type="button" class="secondary" @click="renameOpen = false">
            {{ $t('common.cancel') }}
          </button>
          <button type="submit" class="primary" :disabled="!renamePath.trim()">
            {{ $t('common.save') }}
          </button>
        </div>
      </form>
    </dialog>

    <!-- 查看引用 -->
    <dialog v-if="refsOpen" open class="files-dialog" @close="refsOpen = false">
      <header class="files-dialog-heading">
        <h3>{{ $t('problemFiles.referencesTitle', { path: refsPath }) }}</h3>
        <IconButton @click="refsOpen = false" />
      </header>
      <p v-if="refsList.length === 0" class="muted">
        {{ $t('problemFiles.referencesEmpty') }}
      </p>
      <ul v-else class="refs-list">
        <li v-for="(item, index) in refsList" :key="index">
          {{ $t(`problemFiles.refSource.${item.source}`) }} ·
          {{
            $t('problemFiles.refCase', { group: item.group, no: item.caseNo })
          }}
          ·
          {{ $t(`problemFiles.refRole.${item.role}`) }}
        </li>
      </ul>
    </dialog>

    <Teleport to="body">
      <div
        v-if="dragging && ghostStyle"
        class="problem-files-ghost"
        :style="ghostStyle"
      >
        {{ $t('problemFiles.dragGhost', { count: selectedFiles.length }) }}
      </div>
    </Teleport>
  </aside>
</template>

<style scoped>
.files-dialog-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.files-dialog-heading h3 {
  margin: 0;
}
.problem-files-panel {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
  height: 100%;
  box-sizing: border-box;
  padding: 10px 12px;
  border: 0;
  border-radius: 0;
  background: var(--surface, inherit);
  overflow: auto;
}
.problem-files-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.problem-files-head h3 {
  margin: 0;
  font-size: 14px;
}
.problem-files-views {
  display: flex;
  gap: 4px;
}
.problem-files-views .active {
  border-color: var(--primary);
  color: var(--primary);
}
.problem-files-dir {
  font-size: 11.5px;
  margin: 0;
  opacity: 0.75;
}
.problem-files-error {
  color: #e5484d;
  font-size: 12px;
  margin: 0;
}
.problem-files-empty {
  font-size: 12px;
  margin: 0;
}
.problem-files-tree {
  list-style: none;
  margin: 0;
  padding: 0;
  overflow-y: auto;
  flex: 1;
  min-height: 120px;
  user-select: none;
  cursor: grab;
}
.problem-files-tree:active {
  cursor: grabbing;
}
.tree-ref {
  flex: none;
  font-size: 10px;
  padding: 0 5px;
  border-radius: 999px;
  background: color-mix(in srgb, #4c6ef5 18%, transparent);
  color: var(--primary, #4c6ef5);
  font-weight: 600;
}
.problem-files-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-height: 0;
  flex: 1;
  user-select: none;
}
.files-breadcrumb {
  display: flex;
  align-items: center;
  gap: 2px;
  font-size: 12px;
  flex-wrap: wrap;
}
.crumb {
  border: none;
  background: none;
  padding: 2px 4px;
  border-radius: 4px;
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.crumb:hover {
  background: var(--surface-muted, #8881);
}
.crumb--current {
  font-weight: 700;
}
.files-table {
  display: flex;
  flex-direction: column;
  overflow: auto;
  cursor: grab;
  min-height: 120px;
}
.files-table:active {
  cursor: grabbing;
}
.files-row {
  display: grid;
  grid-template-columns: minmax(80px, 1fr) 52px 74px 44px;
  gap: 6px;
  align-items: center;
  padding: 2px 6px;
  border-radius: 6px;
  font-size: 12.5px;
  border: none;
  background: none;
  color: inherit;
  text-align: left;
  width: 100%;
  cursor: default;
}
.files-row--head {
  font-size: 11px;
  opacity: 0.65;
  border-bottom: 1px solid var(--border);
  border-radius: 0;
  position: sticky;
  top: 0;
  background: var(--surface, #fff);
}
.files-row:not(.files-row--head):hover {
  background: var(--surface-muted, #8881);
}
/* 单击选中：实底主题色 + 左缘高亮条，与悬停（浅灰）/未选中明确区分。 */
.files-row--selected,
.files-row--selected:hover {
  background: color-mix(in srgb, var(--primary, #2563eb) 22%, transparent);
  box-shadow: inset 3px 0 0 var(--primary, #2563eb);
  font-weight: 600;
}
.file-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.problem-files-import {
  flex: none;
}
.problem-files-hint {
  font-size: 11px;
  margin: 0;
}
.files-dialog {
  position: fixed;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  z-index: 220;
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 16px;
  min-width: 320px;
  background: var(--surface-raised);
  color: var(--text);
  box-shadow: var(--shadow);
}
.files-dialog::backdrop {
  background: rgba(0, 0, 0, 0.35);
}
.files-dialog h3 {
  margin: 0 0 10px;
  font-size: 14px;
  overflow-wrap: anywhere;
}
.files-dialog form {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.files-dialog label {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 13px;
}
.files-dialog-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
.refs-list {
  margin: 0;
  padding-left: 18px;
  font-size: 12.5px;
  max-height: 260px;
  overflow: auto;
}
.refs-list li {
  margin: 4px 0;
}
.problem-files-ghost {
  position: fixed;
  z-index: 90;
  pointer-events: none;
  padding: 6px 12px;
  border-radius: 999px;
  background: var(--primary);
  color: white;
  font-size: 12.5px;
  font-weight: 700;
  box-shadow: 0 8px 20px rgb(0 0 0 / 25%);
}
</style>
