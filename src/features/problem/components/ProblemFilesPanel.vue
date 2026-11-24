<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { isAxiosError } from 'axios'
import { useI18n } from 'vue-i18n'
import ConfirmDialog from '../../../shared/components/ConfirmDialog.vue'
import type { ContextMenuItem } from '../../../shared/components/ContextMenu.vue'
import FileUploadField from '../../file/FileUploadField.vue'
import { uploadBatches } from '../../file/upload-queue'
import type { ProblemFilesUploadRequest } from '../../file/FileUploadField.vue'
import { uploadQueue, uploadAccountKey } from '../../file/upload-jobs'
import type { UploadProgressEvent } from '../../file/upload-stream'
import { downloadBatchFiles, downloadFile } from '../../file/api'
import FileManager from '../../file-manager/FileManager.vue'
import type { FileManagerEntry } from '../../file-manager/types'
import {
  clearFileManagerClipboard,
  getFileManagerClipboard,
} from '../../file-manager/clipboard'
import { notify } from '../../../shared/notifications/notifications'
import {
  createIdempotencyKey,
  getApiErrorMessage,
} from '../../../shared/api/http'
import {
  createProblemFilesApi,
  type ProblemFileEntry,
  type ProblemFileTreeOperation,
} from '../problem-files-api'
import {
  isProblemDirectoryMarker,
  problemDirectoryExists,
  problemDownloadEntries,
  problemFileManagerEntries,
  selectedProblemFileRecords,
} from '../problem-file-tree'
import { useProblemEditorSession } from '../editor-session'
import { useAuthStore } from '../../auth/stores/auth'
import { buildImportPlan, type ImportPlan } from '../problem-package'
import ProblemFileHistoryDialog from './ProblemFileHistoryDialog.vue'

const editorSession = useProblemEditorSession()
const problemFilesApi = createProblemFilesApi(editorSession)
const props = defineProps<{
  slug: string
  problemType?: string
  references?: Record<
    string,
    Array<{ source: string; group: string; caseNo: number; role: string }>
  >
}>()
const emit = defineEmits<{
  imported: [plan: ImportPlan]
  setJudgeAsset: [
    role:
      'interactor' | 'checker' | 'header' | 'harness' | 'prepend' | 'append',
    file: { id: string; path: string },
  ]
}>()
const { t } = useI18n()
const auth = useAuthStore()

const historyOpen = ref(false)
const files = ref<ProblemFileEntry[]>([])
const loading = ref(false)
const operating = ref(false)
const importing = ref(false)
const selectedIds = ref<string[]>([])
const currentDir = ref('')
const errorMessage = ref('')
const problemSpace = computed(() => `problem:${props.slug}`)
const busy = computed(() => operating.value)
let filesLoadGeneration = 0

function parentPath(value: string) {
  const index = value.lastIndexOf('/')
  return index < 0 ? '' : value.slice(0, index)
}

function baseName(value: string) {
  const index = value.lastIndexOf('/')
  return index < 0 ? value : value.slice(index + 1)
}

const fileRows = computed(() =>
  files.value.filter((file) => !isProblemDirectoryMarker(file)),
)
const entries = computed<FileManagerEntry[]>(() =>
  problemFileManagerEntries(files.value, currentDir.value),
)

const selectedRows = computed(() =>
  entries.value.filter((entry) => selectedIds.value.includes(entry.id)),
)
const selectedFiles = computed(() =>
  selectedProblemFileRecords(
    files.value,
    selectedIds.value,
    selectedRows.value,
  ),
)

const referenceCounts = computed(() => {
  const counts = new Map<string, number>()
  for (const [id, refs] of Object.entries(props.references ?? {}))
    counts.set(id, refs.length)
  return counts
})

async function load() {
  const run = ++filesLoadGeneration
  const slug = props.slug
  loading.value = true
  errorMessage.value = ''
  try {
    const result = await problemFilesApi.list(slug)
    if (run !== filesLoadGeneration || slug !== props.slug) return
    files.value = result.items
    const liveIds = new Set(entries.value.map((entry) => entry.id))
    selectedIds.value = selectedIds.value.filter((id) => liveIds.has(id))
    if (
      currentDir.value &&
      !problemDirectoryExists(files.value, currentDir.value)
    )
      currentDir.value = parentPath(currentDir.value)
  } catch (error) {
    if (run === filesLoadGeneration)
      errorMessage.value = getApiErrorMessage(error)
  } finally {
    if (run === filesLoadGeneration) loading.value = false
  }
}

function onBackgroundUploadFinished(event: Event) {
  const detail = (event as CustomEvent<{ slug: string; account: string }>)
    .detail
  if (detail?.slug === props.slug && detail.account === accountKey())
    void load()
}

function navigate(directory: string) {
  onPointerUp()
  currentDir.value = directory
  selectedIds.value = []
}

function directFilesFor(entriesToExpand: FileManagerEntry[]) {
  const fileIds = new Set<string>()
  const directories = entriesToExpand
    .filter((entry) => entry.kind === 'directory')
    .map((entry) => entry.path)
  for (const entry of entriesToExpand)
    if (entry.kind === 'file') fileIds.add(entry.fileId ?? entry.id)
  return fileRows.value.filter(
    (file) =>
      fileIds.has(file.id) ||
      directories.some((directory) => file.path.startsWith(`${directory}/`)),
  )
}

const ARCHIVE_PATTERN = /\.(zip|tar|tgz|tar\.gz|txz|tar\.xz|7z|rar)$/i
const judgeAssetRoles = computed(() => {
  const roles: Array<{
    role: 'interactor' | 'checker' | 'header' | 'harness' | 'prepend' | 'append'
    key: string
  }> = []
  const interactive =
    props.problemType === 'interactive' || props.problemType === 'communication'
  if (interactive) roles.push({ role: 'interactor', key: 'menuSetInteractor' })
  if (
    props.problemType === 'traditional' ||
    props.problemType === 'output_only'
  )
    roles.push({ role: 'checker', key: 'menuSetChecker' })
  if (props.problemType !== 'output_only') {
    roles.push({ role: 'header', key: 'menuSetHeader' })
    roles.push({ role: 'prepend', key: 'menuSetPrepend' })
    roles.push({ role: 'append', key: 'menuSetAppend' })
  }
  if (props.problemType === 'communication')
    roles.push({ role: 'harness', key: 'menuSetHarness' })
  return roles
})

function actionsForEntry(entry: FileManagerEntry | null): ContextMenuItem[] {
  const hasClipboard = Boolean(getFileManagerClipboard())
  const common: ContextMenuItem[] = [
    { key: 'upload', label: t('problemFiles.menuUpload'), icon: '⬆' },
    { key: 'mkdir', label: t('problemFiles.menuMkdir'), icon: '＋' },
    {
      key: 'paste',
      label: t('problemFiles.menuPaste'),
      icon: '📋',
      disabled: !hasClipboard,
    },
  ]
  if (!entry) {
    if (selectedRows.value.length > 0) {
      common.push(
        {
          key: 'import',
          label: t('problemFiles.importSelected', {
            count: selectedFiles.value.length,
          }),
          icon: '⚙',
          disabled:
            selectedFiles.value.length === 0 || importing.value || busy.value,
        },
        {
          key: 'delete',
          label: t('problemFiles.deleteSelected', {
            count: selectedFiles.value.length,
          }),
          icon: '🗑',
          danger: true,
        },
      )
    }
    return common
  }

  const file = entry.kind === 'file'
  const actions: ContextMenuItem[] = [
    { key: 'download', label: t('problemFiles.menuDownload'), icon: '⬇' },
    ...(file || selectedFiles.value.length > 0
      ? [
          {
            key: 'import',
            label: t('problemFiles.importSelected', {
              count: selectedFiles.value.length,
            }),
            icon: '⚙',
            disabled:
              selectedFiles.value.length === 0 || importing.value || busy.value,
          },
        ]
      : []),
    { key: 'rename', label: t('problemFiles.menuRename'), icon: '✎' },
    { key: 'move', label: t('problemFiles.menuMove'), icon: '↪' },
    { key: 'copy', label: t('problemFiles.menuCopy'), icon: '▢' },
    { key: 'cut', label: t('problemFiles.menuCut'), icon: '✂' },
    {
      key: 'paste',
      label: t('problemFiles.menuPaste'),
      icon: '📋',
      disabled: !hasClipboard,
    },
    ...(file
      ? [
          {
            key: 'properties',
            label: t('problemFiles.menuProperties'),
            icon: 'ⓘ',
          },
        ]
      : []),
    ...(file && ARCHIVE_PATTERN.test(entry.path)
      ? [{ key: 'extract', label: t('problemFiles.menuExtract'), icon: '🗜' }]
      : []),
  ]
  if (file) {
    actions.push({
      key: 'references',
      label: t('problemFiles.menuReferences', {
        count: referenceCounts.value.get(entry.id) ?? 0,
      }),
      icon: '🔗',
    })
    const sourceLike = /\.(c|cc|cpp|cxx|hpp|hxx|h|txt)$/i.test(entry.path)
    if (sourceLike)
      for (const candidate of judgeAssetRoles.value)
        actions.push({
          key: `set-${candidate.role}`,
          label: t(`problemFiles.${candidate.key}`),
          icon: '⚙',
        })
  }
  actions.push({
    key: 'delete',
    label:
      entry.kind === 'directory'
        ? t('problemFiles.menuDeleteDir')
        : t('common.delete'),
    icon: '🗑',
    danger: true,
  })
  return actions
}

const emptyActions = computed(() => actionsForEntry(null))
const uploadPicker = ref<InstanceType<typeof FileUploadField>>()
function openUpload() {
  uploadPicker.value?.openPicker()
}

function accountKey() {
  return uploadAccountKey(auth.user?.id)
}

function enqueueProblemFiles(
  request: ProblemFilesUploadRequest,
  targetSlug = props.slug,
  capturedAccount = accountKey(),
) {
  if (
    !targetSlug ||
    capturedAccount !== accountKey() ||
    (request.kind === 'files' && request.files.length === 0)
  )
    return false
  if (!uploadQueue.canEnqueue()) {
    notify(t('uploadQueue.capacity'), 'error')
    return false
  }
  const uploadId = createIdempotencyKey()
  const operationId = request.operationId
  const task =
    request.kind === 'files'
      ? {
          kind: 'files' as const,
          files: request.files.map((item) => ({ ...item })),
        }
      : { ...request }
  const destination =
    task.kind === 'files' ? task.files[0]?.dir || '' : task.dir
  const label =
    task.kind === 'link'
      ? `${task.name || t('problemFiles.upload')} → ${[targetSlug, destination].filter(Boolean).join('/')}`
      : `${task.files
          .slice(0, 3)
          .map(({ file }) => file.name)
          .join(
            ', ',
          )}${task.files.length > 3 ? ` +${task.files.length - 3}` : ''} (${task.files.length}) → ${[targetSlug, destination].filter(Boolean).join('/')}`
  return uploadQueue.enqueue({
    id: uploadId,
    label,
    ...(task.kind === 'files'
      ? {
          fileNames: task.files.map(({ file, dir }) =>
            [dir, file.name].filter(Boolean).join('/'),
          ),
        }
      : {}),
    account: capturedAccount,
    problemSlug: targetSlug,
    run: async (progress, signal) => {
      const entries: ProblemFileEntry[] = []
      try {
        if (task.kind === 'link') {
          const result = await problemFilesApi.importUrlQueued(
            targetSlug,
            task.url,
            task.dir,
            task.name,
            operationId,
            uploadId,
            (event: UploadProgressEvent) => {
              progress({
                phase: event.phase,
                ...(event.bytes !== undefined && event.totalBytes
                  ? {
                      percent: Math.floor(
                        (event.bytes * 100) / event.totalBytes,
                      ),
                    }
                  : {}),
                fileIndex: event.fileIndex,
                fileCount: event.fileCount,
                bytes: event.bytes,
                totalBytes: event.totalBytes,
              })
            },
            signal,
          )
          signal.throwIfAborted()
          entries.push(...result.items)
        } else {
          const batches = uploadBatches(task.files, (item) => item.file)
          for (let index = 0; index < batches.length; index++) {
            signal.throwIfAborted()
            const batch = batches[index]!
            const saved = await problemFilesApi.upload(
              targetSlug,
              batch,
              () => undefined,
              operationId,
              signal,
              undefined,
              {
                uploadId: createIdempotencyKey(),
                onProgress: (event) => {
                  progress({
                    phase: event.phase,
                    batchIndex: index + 1,
                    batchCount: batches.length,
                    bytes: event.bytes,
                    totalBytes: event.totalBytes,
                    ...(event.bytes !== undefined && event.totalBytes
                      ? {
                          percent: Math.floor(
                            (event.bytes / event.totalBytes) * 100,
                          ),
                        }
                      : {}),
                  })
                },
              },
            )
            signal.throwIfAborted()
            if (saved.length !== batch.length)
              throw new Error(t('files.unexpectedResponse'))
            entries.push(...saved)
          }
        }
        notify(t('problemFiles.uploaded', { count: entries.length }), 'success')
      } finally {
        if (entries.length && !signal.aborted)
          window.dispatchEvent(
            new CustomEvent('hsoj:problem-files-uploaded', {
              detail: {
                slug: targetSlug,
                account: capturedAccount,
                count: entries.length,
              },
            }),
          )
      }
    },
  })
}

async function onDrop(event: DragEvent) {
  const targetSlug = props.slug
  const capturedAccount = accountKey()
  const items = [...(event.dataTransfer?.items ?? [])]
  const payload: Array<{ file: File; dir: string }> = []
  const targetDirectory = currentDir.value
  const prefix = targetDirectory ? `${targetDirectory}/` : ''
  const fsEntries = items
    .map((item) => item.webkitGetAsEntry?.())
    .filter((entry): entry is FileSystemEntry => Boolean(entry))
  for (const entry of fsEntries) await walkEntry(entry, prefix, payload)
  if (fsEntries.length === 0)
    for (const file of event.dataTransfer?.files ?? [])
      payload.push({ file, dir: targetDirectory })
  if (capturedAccount !== accountKey()) return
  enqueueProblemFiles(
    { kind: 'files', files: payload, operationId: createIdempotencyKey() },
    targetSlug,
    capturedAccount,
  )
}

async function walkEntry(
  entry: FileSystemEntry,
  prefix: string,
  payload: Array<{ file: File; dir: string }>,
) {
  if (entry.isFile) {
    const file = await new Promise<File | null>((resolve) =>
      (entry as FileSystemFileEntry).file(
        (value) => resolve(value),
        () => resolve(null),
      ),
    )
    if (file) payload.push({ file, dir: prefix.replace(/\/$/, '') })
    return
  }
  const reader = (entry as FileSystemDirectoryEntry).createReader()
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((resolve) =>
      reader.readEntries(
        (entries) => resolve(entries),
        () => resolve([]),
      ),
    )
    if (batch.length === 0) break
    for (const child of batch)
      await walkEntry(child, `${prefix}${entry.name}/`, payload)
  }
}

type PendingOperation = {
  operation: ProblemFileTreeOperation
  replaceable: boolean
  clearClipboardNonce?: number
}
const pendingReplace = ref<PendingOperation | null>(null)
const replaceDialog = ref<InstanceType<typeof ConfirmDialog>>()

function fileInUseMessage(error: unknown) {
  if (
    !isAxiosError(error) ||
    error.response?.data?.error?.code !== 'file_in_use'
  )
    return null
  const blocked = Object.keys(error.response?.data?.error?.details?.files ?? {})
  const names = files.value
    .filter((file) => blocked.includes(file.id))
    .slice(0, 5)
    .map((file) => file.path)
    .join(', ')
  return t('problemFiles.deleteInUse', { files: names })
}

async function runOperation(
  pending: PendingOperation,
  allowConflictPrompt = true,
) {
  if (operating.value) return false
  operating.value = true
  try {
    await problemFilesApi.operate(props.slug, {
      ...pending.operation,
      reason: pending.operation.reason ?? t('problemFiles.operationReason'),
    })
    if (pending.clearClipboardNonce !== undefined)
      clearFileManagerClipboard(problemSpace.value, pending.clearClipboardNonce)
    await load()
    return true
  } catch (error) {
    const inUse = fileInUseMessage(error)
    if (inUse) {
      notify(inUse, 'error')
    } else if (
      allowConflictPrompt &&
      pending.replaceable &&
      isAxiosError(error) &&
      error.response?.status === 409 &&
      error.response?.data?.error?.code === 'path_exists'
    ) {
      pendingReplace.value = pending
      replaceDialog.value?.show()
    } else {
      notify(getApiErrorMessage(error), 'error')
    }
    return false
  } finally {
    operating.value = false
  }
}

async function confirmReplace() {
  const pending = pendingReplace.value
  pendingReplace.value = null
  if (!pending) return
  await runOperation(
    { ...pending, operation: { ...pending.operation, replace: true } },
    false,
  )
}

const pendingDelete = ref<{
  operation: ProblemFileTreeOperation
  count: number
} | null>(null)
const deleteDialog = ref<InstanceType<typeof ConfirmDialog>>()
function requestDelete(
  rows: FileManagerEntry[],
  anchor?: HTMLElement | Event | { x: number; y: number },
) {
  const unique = [...new Map(rows.map((entry) => [entry.id, entry])).values()]
  const count = directFilesFor(unique).length
  if (unique.length === 0) return
  if (count > 10000) {
    notify(t('problemFiles.deleteTooMany'), 'error')
    return
  }
  pendingDelete.value = {
    operation: {
      action: 'delete',
      entryIds: unique.map((entry) => entry.id),
      reason: t('problemFiles.deleteReason'),
    },
    count,
  }
  deleteDialog.value?.show(anchor)
}
async function confirmDelete() {
  const operation = pendingDelete.value
  pendingDelete.value = null
  if (!operation) return
  const success = await runOperation({
    operation: operation.operation,
    replaceable: false,
  })
  if (success) {
    selectedIds.value = []
    notify(t('problemFiles.deleted', { count: operation.count }), 'success')
  }
}

const formDialog = ref<HTMLDialogElement>()
const formMode = ref<'mkdir' | 'rename' | 'move'>('mkdir')
const formName = ref('')
const formDestination = ref('')
const formEntry = ref<FileManagerEntry>()
const formError = ref('')
const formTitle = computed(() =>
  t(
    formMode.value === 'mkdir'
      ? 'problemFiles.menuMkdir'
      : formMode.value === 'rename'
        ? 'problemFiles.renameTitle'
        : 'problemFiles.moveTitle',
  ),
)
function openForm(mode: 'mkdir' | 'rename' | 'move', entry?: FileManagerEntry) {
  formMode.value = mode
  formEntry.value = entry
  formError.value = ''
  formName.value = mode === 'rename' && entry ? entry.name : ''
  formDestination.value =
    mode === 'move'
      ? currentDir.value
      : entry
        ? parentPath(entry.path)
        : currentDir.value
  formDialog.value?.showModal()
}
function closeForm() {
  formDialog.value?.close()
}
async function submitForm() {
  formError.value = ''
  const name = formName.value.trim()
  const destinationPath = formDestination.value.trim().replace(/^\/+|\/+$/g, '')
  let operation: ProblemFileTreeOperation
  if (formMode.value === 'mkdir') {
    operation = { action: 'mkdir', destinationPath: currentDir.value, name }
  } else if (formMode.value === 'rename' && formEntry.value) {
    operation = { action: 'rename', entryIds: [formEntry.value.id], name }
  } else if (formMode.value === 'move' && formEntry.value) {
    operation = {
      action: 'move',
      entryIds: [formEntry.value.id],
      destinationPath,
    }
  } else return
  const success = await runOperation({
    operation,
    replaceable: formMode.value !== 'mkdir',
  })
  if (success) {
    closeForm()
    if (formMode.value === 'mkdir')
      notify(
        t('problemFiles.mkdirDone', {
          dir: [currentDir.value, name].filter(Boolean).join('/'),
        }),
        'success',
      )
  }
}

const propertiesDialog = ref<HTMLDialogElement>()
const propertiesEntry = ref<FileManagerEntry>()
const propertiesReferences = computed(() => {
  const entry = propertiesEntry.value
  if (!entry) return []
  const ids =
    entry.kind === 'file'
      ? [entry.fileId ?? entry.id]
      : fileRows.value
          .filter((file) => file.path.startsWith(`${entry.path}/`))
          .map((file) => file.id)
  return ids.flatMap((id) => props.references?.[id] ?? [])
})
const propertiesFile = computed(() => {
  const entry = propertiesEntry.value
  if (!entry || entry.kind !== 'file') return undefined
  return files.value.find((file) => file.id === (entry.fileId ?? entry.id))
})
function openProperties(entry: FileManagerEntry) {
  propertiesEntry.value = entry
  propertiesDialog.value?.showModal()
}

async function downloadSelection(rows: FileManagerEntry[]) {
  const expanded = directFilesFor(rows)
  const hasDirectory = rows.some((entry) => entry.kind === 'directory')
  const archiveEntries = problemDownloadEntries(files.value, rows)
  if (archiveEntries.length === 0) return
  try {
    if (!hasDirectory && expanded.length === 1) {
      const file = expanded[0]!
      await downloadFile(file.id, baseName(file.path), 'testdata')
    } else {
      await downloadBatchFiles(archiveEntries, 'problem-files.zip')
    }
  } catch (error) {
    notify(getApiErrorMessage(error), 'error')
  }
}

async function extract(entry: FileManagerEntry) {
  try {
    await problemFilesApi.extract(props.slug, entry.fileId ?? entry.id)
    await load()
    notify(t('problemFiles.extracted', { count: 1, skipped: 0 }), 'success')
  } catch (error) {
    notify(getApiErrorMessage(error), 'error')
  }
}

async function importSelected() {
  if (importing.value || selectedFiles.value.length === 0) return
  importing.value = true
  errorMessage.value = ''
  try {
    const byPath = new Map(fileRows.value.map((file) => [file.path, file]))
    const dirs = selectedFiles.value.map((file) => parentPath(file.path))
    let commonDir = dirs[0] ?? ''
    for (const dir of dirs.slice(1)) {
      while (
        commonDir &&
        dir !== commonDir &&
        !dir.startsWith(`${commonDir}/`)
      ) {
        commonDir = parentPath(commonDir)
      }
    }
    const loader = async (name: string) => {
      const clean = name.replace(/^\.\//, '')
      const preferred =
        commonDir && !clean.startsWith(`${commonDir}/`)
          ? byPath.get(`${commonDir}/${clean}`)
          : undefined
      const file =
        preferred ??
        byPath.get(clean) ??
        [...byPath.values()].find(
          (candidate) =>
            candidate.path.replace(/^.*\//, '') === clean ||
            candidate.path.endsWith(`/${clean}`),
        )
      return file ? problemFilesApi.text(props.slug, file.id) : null
    }
    const mapped = selectedFiles.value.map((file) => ({
      ...file,
      name: file.path,
    }))
    const plan = await buildImportPlan(mapped, loader)
    if (plan.groups.every((group) => group.cases.length === 0)) {
      if (plan.warnings.length > 0) {
        notify(plan.warnings.join('；'), 'warning')
      }
      errorMessage.value = t('problemFiles.noPairs')
      return
    }
    emit('imported', plan)
    notify(
      t('problemFiles.imported', {
        format: plan.format,
        cases: plan.groups.reduce(
          (count, group) => count + group.cases.length,
          0,
        ),
      }),
      'success',
    )
    if (plan.warnings.length > 0) {
      notify(plan.warnings.join('；'), 'warning')
    }
  } catch (error) {
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    importing.value = false
  }
}

function emitJudgeAsset(
  role: 'interactor' | 'checker' | 'header' | 'harness' | 'prepend' | 'append',
  entry: FileManagerEntry,
) {
  emit('setJudgeAsset', role, {
    id: entry.fileId ?? entry.id,
    path: entry.path,
  })
}

async function onAction(
  key: string,
  rows: FileManagerEntry[],
  anchor?: { x: number; y: number },
) {
  const targets = rows.length > 0 ? rows : selectedRows.value
  const first = targets[0]
  if (key === 'upload') return openUpload()
  if (key === 'mkdir') return openForm('mkdir')
  if (key === 'import') return void importSelected()
  if (key === 'delete') return requestDelete(targets, anchor)
  if (key === 'download') return void downloadSelection(targets)
  if (key === 'properties' && first) return openProperties(first)
  if (key === 'references' && first) return openProperties(first)
  if (key === 'extract' && first) return void extract(first)
  if (key === 'rename' && first) return openForm('rename', first)
  if (key === 'move' && first) {
    if (targets.length === 1) return openForm('move', first)
    return void runOperation({
      operation: {
        action: 'move',
        entryIds: targets.map((entry) => entry.id),
        destinationPath: currentDir.value,
      },
      replaceable: true,
    })
  }
  if (key === 'paste') {
    const clipboard = getFileManagerClipboard()
    if (!clipboard || clipboard.space !== problemSpace.value) return
    await runOperation({
      operation: {
        action: clipboard.mode === 'cut' ? 'move' : 'copy',
        entryIds: clipboard.entries.map((entry) => entry.id),
        destinationPath: currentDir.value,
      },
      replaceable: true,
      clearClipboardNonce:
        clipboard.mode === 'cut' ? clipboard.nonce : undefined,
    })
    return
  }
  if (key.startsWith('set-') && first) {
    const role = key.slice('set-'.length) as
      'interactor' | 'checker' | 'header' | 'harness' | 'prepend' | 'append'
    emitJudgeAsset(role, first)
    notify(t('problemFiles.judgeAssetSet', { path: first.path }), 'success')
  }
}

const dragging = ref(false)
const ghostStyle = ref<{ left: string; top: string } | null>(null)
let pointerId = -1
let dragStart: { x: number; y: number; entry: FileManagerEntry } | null = null
let suppressClick = false
function startPointerDrag(event: PointerEvent) {
  if (
    !event.isPrimary ||
    event.button !== 0 ||
    event.shiftKey ||
    event.ctrlKey ||
    event.metaKey
  )
    return
  const target = event.target as HTMLElement
  if (target.closest('button, input, a, [role=button]')) return
  const row = target.closest<HTMLElement>('[data-file-path]')
  const entry = entries.value.find(
    (candidate) => candidate.path === row?.dataset.filePath,
  )
  if (!entry) return
  if (event.pointerType !== 'touch') {
    event.preventDefault()
    window.getSelection()?.removeAllRanges()
    row?.focus({ preventScroll: true })
  }
  pointerId = event.pointerId
  dragStart = { x: event.clientX, y: event.clientY, entry }
  window.addEventListener('pointermove', onPointerMove)
  window.addEventListener('pointerup', onPointerUp)
  window.addEventListener('pointercancel', onPointerUp)
}
function onPointerMove(event: PointerEvent) {
  if (event.pointerId !== pointerId || !dragStart) return
  if (!dragging.value) {
    if (
      Math.hypot(event.clientX - dragStart.x, event.clientY - dragStart.y) < 5
    )
      return
    if (!selectedIds.value.includes(dragStart.entry.id))
      selectedIds.value = [dragStart.entry.id]
    if (selectedFiles.value.length === 0) return
    dragging.value = true
  }
  ghostStyle.value = {
    left: `${event.clientX + 12}px`,
    top: `${event.clientY + 12}px`,
  }
}
function onPointerUp() {
  if (dragging.value) {
    suppressClick = true
    setTimeout(() => {
      suppressClick = false
    }, 0)
  }
  dragging.value = false
  ghostStyle.value = null
  pointerId = -1
  dragStart = null
  window.removeEventListener('pointermove', onPointerMove)
  window.removeEventListener('pointerup', onPointerUp)
  window.removeEventListener('pointercancel', onPointerUp)
}
function onClickCapture(event: MouseEvent) {
  if (!suppressClick) return
  event.preventDefault()
  event.stopPropagation()
}
function isDragging() {
  return dragging.value
}

function reload() {
  void load()
}
watch(
  () => props.slug,
  () => {
    historyOpen.value = false
    selectedIds.value = []
    currentDir.value = ''
    void load()
  },
)
onMounted(() => {
  window.addEventListener(
    'hsoj:problem-files-uploaded',
    onBackgroundUploadFinished,
  )
  void load()
})
onBeforeUnmount(() => {
  filesLoadGeneration++
  window.removeEventListener(
    'hsoj:problem-files-uploaded',
    onBackgroundUploadFinished,
  )
  onPointerUp()
})
defineExpose({ isDragging, selectedFiles, files, reload })
</script>

<template>
  <aside
    class="problem-files-panel"
    @pointerdown.capture="startPointerDrag"
    @click.capture="onClickCapture"
  >
    <div class="problem-files-head">
      <h3>{{ t('problemFiles.title') }}</h3>
      <div class="problem-files-head-actions">
        <FileUploadField
          ref="uploadPicker"
          target="problem-files"
          :problem-slug="slug"
          :upload-dir="currentDir"
          :enqueue-problem-files="enqueueProblemFiles"
          problem-upload-menu
          multiple
          :button-label="t('problemFiles.upload')"
        />
        <button class="secondary" type="button" @click="historyOpen = true">
          {{ t('fileHistory.title') }}
        </button>
      </div>
    </div>
    <p v-if="errorMessage" class="problem-files-error" role="alert">
      {{ errorMessage }}
    </p>
    <FileManager
      v-model:selected-ids="selectedIds"
      :entries="entries"
      :directory="currentDir"
      :space="problemSpace"
      density="compact"
      configurable-columns
      :initial-columns="[]"
      :loading="loading"
      :busy="busy"
      :draggable="false"
      :actions-for-entry="actionsForEntry"
      :empty-actions="emptyActions"
      @navigate="navigate"
      @action="onAction"
      @drop="onDrop"
      @clipboard-mismatch="notify(t('problemFiles.clipboardMismatch'), 'error')"
    >
      <template #references="{ entry }">
        <span
          v-if="entry.kind === 'file' && referenceCounts.get(entry.id)"
          class="problem-files-reference"
          :title="t('problemFiles.referencedTitle')"
        >
          {{
            t('problemFiles.referenced', {
              count: referenceCounts.get(entry.id),
            })
          }}
        </span>
      </template>
    </FileManager>
    <div
      v-if="dragging && ghostStyle"
      class="problem-files-ghost"
      :style="ghostStyle"
    >
      {{ t('problemFiles.dragGhost', { count: selectedFiles.length }) }}
    </div>
    <p class="muted problem-files-hint">{{ t('problemFiles.dragHint') }}</p>

    <ProblemFileHistoryDialog
      :open="historyOpen"
      :slug="slug"
      @close="historyOpen = false"
      @restored="load"
    />
    <ConfirmDialog
      ref="deleteDialog"
      :title="t('common.delete')"
      :message="
        t('problemFiles.confirmDelete', {
          count: pendingDelete?.count ?? 0,
        })
      "
      :confirm-label="t('common.delete')"
      danger
      @confirm="confirmDelete"
      @cancel="pendingDelete = null"
    />
    <ConfirmDialog
      ref="replaceDialog"
      :title="t('problemFiles.restoreReplace')"
      :message="t('problemFiles.restoreReplaceHint')"
      :confirm-label="t('common.confirm')"
      danger
      @confirm="confirmReplace"
      @cancel="pendingReplace = null"
    />
    <dialog
      ref="formDialog"
      class="problem-files-form"
      @cancel.prevent="closeForm"
    >
      <form method="dialog" @submit.prevent="submitForm">
        <h3>{{ formTitle }}</h3>
        <label v-if="formMode !== 'move'">
          {{ t('problemFiles.nameLabel') }}
          <input v-model="formName" required maxlength="255" autofocus />
        </label>
        <label v-else>
          {{ t('problemFiles.destinationLabel') }}
          <input v-model="formDestination" maxlength="4096" autofocus />
        </label>
        <p v-if="formError" role="alert">{{ formError }}</p>
        <div class="problem-files-form-actions">
          <button type="button" class="secondary" @click="closeForm">
            {{ t('common.cancel') }}
          </button>
          <button type="submit" class="primary">
            {{ t('common.confirm') }}
          </button>
        </div>
      </form>
    </dialog>
    <dialog
      ref="propertiesDialog"
      class="problem-files-properties"
      @cancel.prevent="propertiesDialog?.close()"
    >
      <h3>{{ t('problemFiles.propertiesTitle') }}</h3>
      <dl v-if="propertiesEntry">
        <dt>{{ t('fileManager.name') }}</dt>
        <dd>{{ propertiesEntry.path }}</dd>
        <dt>{{ t('problemFiles.propertiesKind') }}</dt>
        <dd>
          {{
            propertiesEntry.kind === 'directory'
              ? t('fileManager.folder')
              : t('fileManager.file')
          }}
        </dd>
        <dt>{{ t('problemFiles.propertiesCreated') }}</dt>
        <dd>{{ new Date(propertiesEntry.createdAt).toLocaleString() }}</dd>
        <template v-if="propertiesEntry.kind === 'file'">
          <dt>{{ t('problemFiles.propertiesSize') }}</dt>
          <dd>{{ propertiesEntry.size }} B</dd>
          <dt>{{ t('problemFiles.propertiesContentType') }}</dt>
          <dd>{{ propertiesFile?.contentType || '—' }}</dd>
          <dt>{{ t('problemFiles.propertiesChecksum') }}</dt>
          <dd>{{ propertiesFile?.checksum || '—' }}</dd>
        </template>
        <dt>{{ t('problemFiles.propertiesReferences') }}</dt>
        <dd>
          <ul v-if="propertiesReferences.length">
            <li
              v-for="(reference, index) in propertiesReferences"
              :key="`${reference.source}:${reference.group}:${reference.caseNo}:${index}`"
            >
              {{ t(`problemFiles.refSource.${reference.source}`) }} ·
              {{ reference.group }} ·
              {{
                t('problemFiles.refCase', {
                  group: reference.group,
                  no: reference.caseNo,
                })
              }}
              · {{ reference.role }}
            </li>
          </ul>
          <span v-else>{{ t('problemFiles.referencesEmpty') }}</span>
        </dd>
      </dl>
      <button
        type="button"
        class="secondary"
        @click="propertiesDialog?.close()"
      >
        {{ t('common.close') }}
      </button>
    </dialog>
  </aside>
</template>

<style scoped>
.problem-files-panel {
  position: relative;
  min-width: 0;
  border-radius: 0;
}
.problem-files-panel :deep(.file-manager-row[data-entry-kind='file']) {
  -webkit-user-select: none;
  user-select: none;
}
.problem-files-head,
.problem-files-form-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}
.problem-files-head-actions {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  align-items: stretch;
  gap: 8px;
  width: 178px;
  max-width: 100%;
  flex: none;
}
.problem-files-head-actions > :deep(.problem-upload-control),
.problem-files-head-actions > .secondary {
  min-width: 0;
}
.problem-files-head-actions > :deep(.problem-upload-control) {
  display: flex;
}
.problem-files-head-actions > .secondary {
  box-sizing: border-box;
  width: 100%;
  min-height: 28px;
  padding: 4px 10px;
  font-size: 12px;
  line-height: 18px;
  white-space: nowrap;
}
.problem-files-head-actions :deep(.problem-upload-button) {
  box-sizing: border-box;
  width: 100%;
  min-height: 28px;
  padding: 4px 10px;
  font-size: 12px;
  line-height: 18px;
  white-space: nowrap;
  justify-content: center;
}
.problem-files-head h3 {
  margin: 0;
}
.problem-files-reference {
  padding: 1px 5px;
  border-radius: 10px;
  color: var(--primary);
  background: var(--primary-soft);
  font-size: 11px;
}
.problem-files-error {
  color: var(--danger);
}
.problem-files-hint {
  margin: 8px;
  font-size: 12px;
}
.problem-files-ghost {
  position: fixed;
  z-index: 999;
  pointer-events: none;
  padding: 6px 10px;
  border: 1px solid var(--primary);
  border-radius: 8px;
  color: var(--primary);
  background: var(--surface);
  box-shadow: 0 8px 24px #0003;
}
.problem-files-form,
.problem-files-properties {
  width: min(620px, 94vw);
  max-height: 85dvh;
  overflow: auto;
  padding: 20px;
  border: 1px solid var(--border);
  border-radius: 10px;
  color: var(--text);
  background: var(--surface);
  box-shadow: 0 20px 80px #0007;
}
.problem-files-form::backdrop,
.problem-files-properties::backdrop {
  background: #0009;
}
.problem-files-form form {
  display: grid;
  gap: 14px;
}
.problem-files-form label {
  display: grid;
  gap: 6px;
}
.problem-files-form input {
  width: 100%;
  min-width: 0;
}
.problem-files-form-actions {
  justify-content: flex-end;
}
.problem-files-properties dl {
  display: grid;
  grid-template-columns: minmax(110px, auto) minmax(0, 1fr);
  gap: 8px 14px;
}
.problem-files-properties dt {
  color: var(--text-muted);
}
.problem-files-properties dd {
  margin: 0;
  overflow-wrap: anywhere;
}
.problem-files-properties ul {
  padding-left: 18px;
}
</style>
