<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { isAxiosError } from 'axios'
import type { ContextMenuItem } from '../shared/components/ContextMenu.vue'
import ConfirmDialog from '../shared/components/ConfirmDialog.vue'
import PaginationBar from '../shared/components/PaginationBar.vue'
import SearchPanel from '../shared/components/SearchPanel.vue'
import { createIdempotencyKey, getApiErrorMessage } from '../shared/api/http'
import { copyText } from '../shared/clipboard/clipboard'
import { notify } from '../shared/notifications/notifications'
import {
  downloadFile,
  FileRequestError,
  isValidImportUrl,
} from '../features/file/api'
import FileImportDomainLinks from '../features/file/FileImportDomainLinks.vue'
import FileManager from '../features/file-manager/FileManager.vue'
import FileHistoryDialog from '../features/file-manager/FileHistoryDialog.vue'
import type { FileHistoryTab } from '../features/file-manager/file-history'
import {
  clearFileManagerClipboard,
  getFileManagerClipboard,
} from '../features/file-manager/clipboard'
import type { FileManagerEntry } from '../features/file-manager/types'
import { driveApi } from '../features/drive/api'
import {
  uploadQueue as backgroundUploads,
  uploadAccountKey,
} from '../features/file/upload-jobs'
import type {
  Drive,
  DriveEntry,
  DriveHistoryChange,
  DriveHistoryOperation,
  DriveOperationRequest,
  DriveShare,
} from '../features/drive/types'

type UploadMode = 'direct' | 'link' | 'plaintext'
type ReplaceRequest = {
  kind: 'operation'
  request: Omit<DriveOperationRequest, 'expectedRevision'>
}

const { t } = useI18n()
const vModal = {
  mounted(element: HTMLDialogElement) {
    if (!element.open) element.showModal()
  },
  beforeUnmount(element: HTMLDialogElement) {
    if (element.open) element.close()
  },
}
const drive = ref<Drive | null>(null)
const directory = ref('')
const entries = ref<FileManagerEntry[]>([])
const selectedIds = ref<string[]>([])
const currentPage = ref(1)
const pageSize = 50
const total = ref(0)
const searchText = ref('')
const query = ref('')
const revision = ref(0)
const loading = ref(true)
const working = ref(false)
const errorMessage = ref('')
const conflictVisible = ref(false)
const successMessage = ref('')
const loadGeneration = ref(0)
const pageGeneration = ref(0)
const historyListGeneration = ref(0)
const historyDetailGeneration = ref(0)
const manager = ref<InstanceType<typeof FileManager>>()
const clipboardSpace = computed(
  () => `drive:${drive.value?.ownerId ?? 'pending'}`,
)
const pageCount = computed(() => Math.max(1, Math.ceil(total.value / pageSize)))

async function loadEntries() {
  const run = ++loadGeneration.value
  loading.value = true
  errorMessage.value = ''
  try {
    const result = await driveApi.entries({
      path: directory.value,
      q: query.value || undefined,
      page: currentPage.value,
      pageSize,
    })
    if (run !== loadGeneration.value) return false
    entries.value = result.items
    directory.value = result.directory
    revision.value = result.revision
    total.value = result.total
    currentPage.value = result.page
    conflictVisible.value = false
    return true
  } catch (cause) {
    if (run === loadGeneration.value)
      errorMessage.value = getApiErrorMessage(cause)
    return false
  } finally {
    if (run === loadGeneration.value) loading.value = false
  }
}

async function initialize() {
  loading.value = true
  try {
    drive.value = await driveApi.drive()
    revision.value = drive.value.revision
    await loadEntries()
  } catch (cause) {
    errorMessage.value = getApiErrorMessage(cause)
    loading.value = false
  }
}

function navigate(path: string) {
  if (working.value || path === directory.value) return
  directory.value = path
  currentPage.value = 1
  selectedIds.value = []
  void loadEntries()
}

function submitSearch() {
  query.value = searchText.value.trim()
  currentPage.value = 1
  selectedIds.value = []
  void loadEntries()
}

function goToPage(page: number) {
  currentPage.value = Math.max(1, Math.min(pageCount.value, page))
  selectedIds.value = []
  void loadEntries()
}

function refreshLatest() {
  conflictVisible.value = false
  void loadEntries()
}

function isConflict(cause: unknown) {
  return (
    (isAxiosError(cause) && cause.response?.status === 409) ||
    (cause instanceof FileRequestError && cause.status === 409)
  )
}

function errorCode(cause: unknown): string {
  if (cause instanceof FileRequestError) return cause.code
  if (isAxiosError(cause))
    return String(cause.response?.data?.error?.code ?? '')
  return ''
}

function isPathCollision(cause: unknown) {
  return isConflict(cause) && errorCode(cause) === 'path_exists'
}

const replaceDialog = ref<InstanceType<typeof ConfirmDialog>>()
const replaceRequest = ref<ReplaceRequest | null>(null)
function handleWriteError(cause: unknown) {
  if (errorCode(cause) === 'invalid_destination') {
    errorMessage.value = t('apiError.invalid_destination')
    return
  }
  if (isConflict(cause)) {
    if (isPathCollision(cause)) {
      errorMessage.value = t('drive.collision')
      replaceDialog.value?.show()
    } else {
      conflictVisible.value = true
      errorMessage.value = t('drive.revisionConflict')
    }
    return
  }
  errorMessage.value = getApiErrorMessage(cause)
}

async function runOperation(
  request: Omit<DriveOperationRequest, 'expectedRevision'>,
): Promise<boolean> {
  if (working.value) return false
  working.value = true
  errorMessage.value = ''
  successMessage.value = ''
  try {
    const result = await driveApi.operation({
      ...request,
      expectedRevision: revision.value,
      operationId: request.operationId ?? createIdempotencyKey(),
    })
    revision.value = result.revision
    successMessage.value = t(`drive.success.${request.action}`)
    selectedIds.value = []
    await loadEntries()
    return true
  } catch (cause) {
    if (isPathCollision(cause) && request.replace !== true)
      replaceRequest.value = { kind: 'operation', request }
    handleWriteError(cause)
    return false
  } finally {
    working.value = false
  }
}

async function confirmReplace() {
  const pending = replaceRequest.value
  if (!pending || working.value) return
  replaceRequest.value = null
  await runOperation({ ...pending.request, replace: true })
}

/* ── Upload popover ─────────────────────────────────────────────── */

const uploadPopoverOpen = ref(false)
const uploadMode = ref<UploadMode | null>(null)
const uploadFiles = ref<File[]>([])
const uploadUrlText = ref('')
const uploadTextName = ref('')
const uploadTextContent = ref('')
const uploadError = ref('')
const uploadInput = ref<HTMLInputElement>()
const folderInput = ref<HTMLInputElement>()
const uploadDirectory = computed(() => directory.value)
const linkUrls = computed(() =>
  uploadUrlText.value
    .split(/\r?\n/)
    .map((value) => value.trim())
    .filter(Boolean),
)
const invalidLink = computed(() =>
  linkUrls.value.some((url) => !isValidImportUrl(url)),
)

function chooseUploadMode(mode: UploadMode) {
  uploadMode.value = mode
  uploadError.value = ''
  uploadFiles.value = []
  uploadUrlText.value = ''
  uploadTextName.value = ''
  uploadTextContent.value = ''
}

function resetUpload() {
  uploadMode.value = null
  uploadFiles.value = []
  uploadUrlText.value = ''
  uploadTextName.value = ''
  uploadTextContent.value = ''
  uploadError.value = ''
}

function mergeUploadFiles(incoming: File[]) {
  uploadFiles.value = [...uploadFiles.value, ...incoming]
}

function addUploadFiles(event: Event) {
  const input = event.target as HTMLInputElement
  mergeUploadFiles([...(input.files ?? [])])
  input.value = ''
}

function removeUploadFile(index: number) {
  uploadFiles.value = uploadFiles.value.filter(
    (_, itemIndex) => itemIndex !== index,
  )
}

async function submitUpload() {
  if (working.value) return
  if (uploadMode.value === 'direct' && uploadFiles.value.length === 0) return
  if (uploadMode.value === 'link') {
    if (linkUrls.value.length === 0 || invalidLink.value) {
      uploadError.value = t('fileImport.invalidUrl')
      return
    }
  }
  if (uploadMode.value === 'plaintext' && !uploadTextName.value.trim()) {
    uploadError.value = t('drive.uploadNameRequired')
    return
  }
  if (!backgroundUploads.canEnqueue()) {
    uploadError.value = t('uploadQueue.capacity')
    return
  }
  const mode = uploadMode.value!
  const files = uploadFiles.value.map((file) => ({
    file,
    relativePath: file.webkitRelativePath || file.name,
  }))
  const urls = linkUrls.value.map((url) => ({ url }))
  const textFiles = [
    {
      name: uploadTextName.value.trim(),
      content: uploadTextContent.value,
      contentType: 'text/plain; charset=utf-8',
    },
  ]
  const targetDirectory = uploadDirectory.value
  const ownerId = drive.value?.ownerId ?? ''
  const pageAtEnqueue = pageGeneration.value
  const session = uploadAccountKey(ownerId)
  const uploadId = createIdempotencyKey()
  const operationId = createIdempotencyKey()
  const notifyCommitted = async (hasChanges: boolean) => {
    if (!hasChanges) return
    const sameAccount = uploadAccountKey(drive.value?.ownerId) === session
    if (sameAccount)
      window.dispatchEvent(
        new CustomEvent('hsoj:drive-uploaded', {
          detail: { account: session, directory: targetDirectory },
        }),
      )
    if (
      sameAccount &&
      pageGeneration.value === pageAtEnqueue &&
      directory.value === targetDirectory
    ) {
      successMessage.value = t('drive.uploaded')
      await loadEntries()
    }
  }
  uploadPopoverOpen.value = false
  resetUpload()
  backgroundUploads.enqueue({
    id: uploadId,
    ...(mode === 'direct'
      ? { fileNames: files.map(({ relativePath }) => relativePath) }
      : {}),
    label:
      mode === 'direct'
        ? `${files
            .slice(0, 3)
            .map(({ file }) => file.name)
            .join(
              ', ',
            )}${files.length > 3 ? ` +${files.length - 3}` : ''} (${files.length}) → ${targetDirectory || '/'}`
        : mode === 'link'
          ? `${urls.length} link(s) → ${targetDirectory || '/'}`
          : `${textFiles[0]!.name} → ${targetDirectory || '/'}`,
    account: session,
    operationId,
    resolveConflict: async (choices, signal) => {
      const result = await driveApi.resolveUpload(operationId, choices, signal)
      signal.throwIfAborted()
      await notifyCommitted(Boolean(result.items?.length))
    },
    run: async (progress, signal) => {
      const fresh = await driveApi.drive()
      if (signal.aborted)
        throw new Error('Upload cancelled because the account changed')
      const onEvent = (event: {
        phase: string
        fileIndex?: number
        fileCount?: number
        bytes?: number
        totalBytes?: number
      }) => {
        progress({
          phase: event.phase,
          ...(mode === 'direct' ? { batchIndex: 1, batchCount: 1 } : {}),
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
      }
      if (mode === 'direct') {
        await driveApi.uploadMultipart(
          {
            expectedRevision: fresh.revision,
            directory: targetDirectory,
            operationId,
            uploadId,
            files,
          },
          (value) => {
            if (typeof value !== 'number') onEvent(value)
          },
          signal,
        )
      } else {
        await driveApi.upload(
          {
            expectedRevision: fresh.revision,
            directory: targetDirectory,
            operationId,
            uploadId,
            ...(mode === 'link' ? { urls } : { textFiles }),
          },
          onEvent,
          signal,
        )
      }
      signal.throwIfAborted()
      progress({ phase: 'completed' })
      await notifyCommitted(true)
    },
  })
}

function onBackgroundDriveUpload(event: Event) {
  const detail = (event as CustomEvent<{ account: string; directory: string }>)
    .detail
  if (
    detail?.account === uploadAccountKey(drive.value?.ownerId) &&
    detail.directory === directory.value
  )
    void loadEntries()
}

function handleUploadDrop(event: DragEvent) {
  if (working.value) return
  const files = [...(event.dataTransfer?.files ?? [])]
  if (files.length === 0) return
  mergeUploadFiles(files)
  uploadMode.value = 'direct'
  uploadPopoverOpen.value = true
  uploadError.value = ''
}

/* ── Context actions ───────────────────────────────────────────── */

const archivePattern = /\.(zip|tar|gz|tgz|tar\.gz|xz|txz|tar\.xz|7z|rar)$/i
const selectedEntries = computed(() =>
  entries.value.filter((entry) => selectedIds.value.includes(entry.id)),
)
const emptyActions = computed<ContextMenuItem[]>(() => [
  { key: 'mkdir', label: t('drive.actions.newFolder'), icon: '＋' },
  { key: 'paste', label: t('drive.actions.paste'), icon: '▣' },
])

function actionsForEntry(entry: FileManagerEntry | null): ContextMenuItem[] {
  if (!entry) return emptyActions.value
  const selectedCount = selectedEntries.value.length
  const single = selectedCount <= 1
  return [
    { key: 'download', label: t('drive.actions.download'), icon: '⬇' },
    {
      key: 'rename',
      label: t('drive.actions.rename'),
      icon: '✎',
      disabled: !single,
    },
    {
      key: 'properties',
      label: t('drive.actions.properties'),
      icon: 'ⓘ',
      disabled: !single,
    },
    {
      key: 'extract',
      label: t('drive.actions.extract'),
      icon: '🗜',
      disabled:
        !single || entry.kind !== 'file' || !archivePattern.test(entry.name),
    },
    { key: 'move', label: t('drive.actions.move'), icon: '→' },
    { key: 'copy', label: t('drive.actions.copy'), icon: '▢' },
    { key: 'cut', label: t('drive.actions.cut'), icon: '✂' },
    { key: 'paste', label: t('drive.actions.paste'), icon: '▣' },
    { key: 'share', label: t('drive.actions.share'), icon: '🔗' },
    {
      key: 'delete',
      label:
        selectedCount > 1
          ? t('drive.actions.deleteSelected', { count: selectedCount })
          : t('drive.actions.delete'),
      icon: '🗑',
      danger: true,
    },
  ]
}

function pathDirectory(path: string) {
  const slash = path.lastIndexOf('/')
  return slash < 0 ? '' : path.slice(0, slash)
}

async function downloadSelection(items: FileManagerEntry[]) {
  if (items.length === 0 || working.value) return
  working.value = true
  errorMessage.value = ''
  try {
    let blob: Blob
    let filename: string
    if (items.length === 1 && items[0]!.kind === 'file') {
      await downloadFile(items[0]!.fileId!, items[0]!.name, 'userdata')
      return
    }
    blob = await driveApi.downloadEntries(items.map((item) => item.id))
    filename = 'drive-files.zip'
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = filename
    document.body.append(anchor)
    anchor.click()
    anchor.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  } catch (cause) {
    errorMessage.value = getApiErrorMessage(cause)
  } finally {
    working.value = false
  }
}

const renameOpen = ref(false)
const renameEntry = ref<FileManagerEntry | null>(null)
const renameName = ref('')
function openRename(items: FileManagerEntry[]) {
  if (items.length !== 1) return
  renameEntry.value = items[0]!
  renameName.value = items[0]!.name
  renameOpen.value = true
}
async function commitRename() {
  const item = renameEntry.value
  const name = renameName.value.trim()
  if (!item || !name || name.includes('/')) return
  const success = await runOperation({
    action: 'rename',
    entryIds: [item.id],
    destinationPath: pathDirectory(item.path),
    name,
  })
  if (success) renameOpen.value = false
}

const mkdirOpen = ref(false)
const mkdirName = ref('')
async function commitMkdir() {
  const name = mkdirName.value.trim()
  if (!name || name.includes('/')) return
  const success = await runOperation({
    action: 'mkdir',
    destinationPath: directory.value,
    name,
  })
  if (success) mkdirOpen.value = false
}

const moveOpen = ref(false)
const moveEntries = ref<FileManagerEntry[]>([])
const moveDestination = ref('')
const moveTargets = computed(() => {
  const targets = new Set<string>(['', directory.value])
  const parts = directory.value.split('/').filter(Boolean)
  let path = ''
  for (const part of parts) {
    path = path ? `${path}/${part}` : part
    targets.add(path)
  }
  for (const entry of entries.value)
    if (entry.kind === 'directory') targets.add(entry.path)
  return [...targets]
})
function openMove(items: FileManagerEntry[]) {
  if (!items.length) return
  moveEntries.value = items
  moveDestination.value = directory.value
  moveOpen.value = true
}
async function commitMove() {
  const success = await runOperation({
    action: 'move',
    entryIds: moveEntries.value.map((item) => item.id),
    destinationPath: moveDestination.value.trim().replace(/^\/+|\/+$/g, ''),
  })
  if (success) moveOpen.value = false
}

const propertiesEntry = ref<FileManagerEntry | null>(null)
const propertiesOpen = ref(false)
function openProperties(items: FileManagerEntry[]) {
  if (items.length !== 1) return
  propertiesEntry.value = items[0]!
  propertiesOpen.value = true
}

const deleteDialog = ref<InstanceType<typeof ConfirmDialog>>()
const pendingDelete = ref<FileManagerEntry[]>([])
function requestDelete(items: FileManagerEntry[], anchor?: { x: number; y: number }) {
  if (items.length === 0) return
  pendingDelete.value = [...items]
  deleteDialog.value?.show(anchor)
}
async function confirmDelete() {
  const items = pendingDelete.value
  if (items.length === 0) return
  const success = await runOperation({
    action: 'delete',
    entryIds: items.map((item) => item.id),
    reason: t('drive.reasons.delete'),
  })
  if (success) pendingDelete.value = []
}

async function pasteClipboard() {
  const source = getFileManagerClipboard()
  if (!source || source.space !== clipboardSpace.value) return
  const success = await runOperation({
    action: source.mode === 'cut' ? 'move' : 'copy',
    entryIds: source.entries.map((entry) => entry.id),
    destinationPath: directory.value,
  })
  if (success && source.mode === 'cut')
    clearFileManagerClipboard(clipboardSpace.value, source.nonce)
}

async function onManagerAction(key: string, items: FileManagerEntry[], anchor?: { x: number; y: number }) {
  if (key === 'paste') return void (await pasteClipboard())
  if (key === 'mkdir') {
    mkdirName.value = ''
    mkdirOpen.value = true
    return
  }
  if (key === 'download') return void (await downloadSelection(items))
  if (key === 'rename') return openRename(items)
  if (key === 'properties') return openProperties(items)
  if (key === 'move') return openMove(items)
  if (key === 'extract') {
    if (items.length === 1)
      await runOperation({ action: 'extract', entryIds: [items[0]!.id] })
    return
  }
  if (key === 'delete') return requestDelete(items, anchor)
  if (key === 'share') return void (await openShareDialog(items))
}

function clipboardMismatch() {
  errorMessage.value = t('fileManager.clipboardMismatch')
}

/* ── Whole-drive grouped history ───────────────────────────────── */

const historyOpen = ref(false)
const historyListLoading = ref(false)
const historyDetailLoading = ref(false)
const historyListError = ref('')
const historyItems = ref<DriveHistoryOperation[]>([])
const historyPage = ref(1)
const historyTotal = ref(0)
const historyOperation = ref<DriveHistoryOperation | null>(null)
const historySource = ref<'before' | 'after'>('after')
const historyTab = ref<FileHistoryTab>('after')
const historyChanges = ref<DriveHistoryChange[]>([])
const historyLogPage = ref(1)
const historyLogPageSize = 50
const historyLogTotal = ref(0)
const historyLogError = ref('')
const historySnapshotEntries = ref<DriveEntry[]>([])
const historyDirectory = ref('')
const historyEntryIds = ref<string[]>([])
const historyEntryPage = ref(1)
const historyEntryTotal = ref(0)
const historyEntryPageSize = 50
const historyError = ref('')
const historyRestoreDialog = ref<InstanceType<typeof ConfirmDialog>>()
const historyReplaceDialog = ref<InstanceType<typeof ConfirmDialog>>()
const pendingHistoryRestore = ref<{
  operationId: string
  entryIds: string[]
  source: 'before' | 'after'
  anchor?: HTMLElement
} | null>(null)
watch(historyOpen, (open) => {
  if (!open) {
    historyListGeneration.value += 1
    historyDetailGeneration.value += 1
    historyEntryIds.value = []
    historyChanges.value = []
    pendingHistoryRestore.value = null
  }
})
const historyEntryPageCount = computed(() =>
  Math.max(1, Math.ceil(historyEntryTotal.value / historyEntryPageSize)),
)
const historyPageCount = computed(() => Math.max(1, Math.ceil(historyTotal.value / 20)))
const historyLogPageCount = computed(() => Math.max(1, Math.ceil(historyLogTotal.value / historyLogPageSize)))
const historyFileItems = computed(() =>
  historyItems.value.map((item) => ({
    id: item.id,
    revision: item.revision,
    actionLabel: historyActionLabel(item.action),
    reason: item.reason,
    createdAt: item.createdAt,
    fileCount: item.fileCount,
  })),
)
function historyActionLabel(action: string) {
  const key = action.startsWith('drive_')
    ? action.slice('drive_'.length)
    : action
  const known: Record<string, string> = {
    upload: 'upload',
    mkdir: 'mkdir',
    rename: 'rename',
    move: 'move',
    copy: 'copy',
    delete: 'delete',
    extract: 'extract',
    restore: 'restore',
  }
  return known[key] ? t(`drive.history.actions.${known[key]}`) : action
}

async function loadHistory(preserveContext = false) {
  const run = ++historyListGeneration.value
  historyListLoading.value = true
  historyListError.value = ''
  try {
    const result = await driveApi.history({
      page: historyPage.value,
      pageSize: 20,
    })
    if (run !== historyListGeneration.value) return
    historyItems.value = result.items
    historyTotal.value = result.total
    historyPage.value = result.page
    if (!preserveContext && (
      !historyOperation.value ||
      !result.items.some((item) => item.id === historyOperation.value?.id)
    )) await selectHistoryOperation(result.items[0] ?? null)
  } catch (cause) {
    if (run !== historyListGeneration.value) return
    historyListError.value = getApiErrorMessage(cause)
  } finally {
    if (run === historyListGeneration.value) historyListLoading.value = false
  }
}

async function loadHistoryDetail() {
  if (!historyOperation.value) return
  const run = ++historyDetailGeneration.value
  const operationId = historyOperation.value.id
  const source = historySource.value
  const path = historyDirectory.value
  const page = historyEntryPage.value
  historyDetailLoading.value = true
  historyError.value = ''
  historySnapshotEntries.value = []
  try {
    const result = await driveApi.historyDetail(operationId, {
      source,
      path,
      page,
      pageSize: historyEntryPageSize,
    })
    if (
      run !== historyDetailGeneration.value ||
      operationId !== historyOperation.value?.id ||
      historyTab.value !== source ||
      source !== historySource.value ||
      path !== historyDirectory.value ||
      page !== historyEntryPage.value
    )
      return
    historySnapshotEntries.value = result.items
    historyDirectory.value = result.directory
    historyEntryTotal.value = result.total
    historyEntryPage.value = result.page
  } catch (cause) {
    if (run !== historyDetailGeneration.value) return
    historyError.value = getApiErrorMessage(cause)
  } finally {
    if (run === historyDetailGeneration.value) historyDetailLoading.value = false
  }
}

function openHistory() {
  historyOpen.value = true
  historyPage.value = 1
  historyOperation.value = null
  historyTab.value = 'after'
  historyLogError.value = ''
  void loadHistory()
}

async function selectHistoryOperation(
  item: DriveHistoryOperation | null,
  preserveLogs = historyTab.value === 'logs',
) {
  historyOperation.value = item
  historySource.value = item?.action === 'delete' ? 'before' : 'after'
  if (!preserveLogs) historyTab.value = historySource.value
  historyDirectory.value = ''
  historyEntryPage.value = 1
  historySnapshotEntries.value = []
  historyChanges.value = []
  historyLogPage.value = 1
  historyLogTotal.value = 0
  historyEntryIds.value = []
  if (!item) return
  if (preserveLogs) await loadHistoryLogs()
  else await loadHistoryDetail()
}

async function changeHistorySource(source: 'before' | 'after') {
  historySource.value = source
  historyTab.value = source
  historyDirectory.value = ''
  historyEntryPage.value = 1
  historyEntryIds.value = []
  await loadHistoryDetail()
}

async function loadHistoryLogs() {
  if (!historyOperation.value || historyTab.value !== 'logs') return
  const run = ++historyDetailGeneration.value
  const operationId = historyOperation.value.id
  const page = historyLogPage.value
  historyDetailLoading.value = true
  historyLogError.value = ''
  historyChanges.value = []
  try {
    const result = await driveApi.historyChanges(operationId, {
      page,
      pageSize: historyLogPageSize,
    })
    if (
      run !== historyDetailGeneration.value ||
      operationId !== historyOperation.value?.id ||
      historyTab.value !== 'logs' ||
      page !== historyLogPage.value
    ) return
    historyChanges.value = result.items
    historyLogTotal.value = result.total
    historyLogPage.value = result.page
  } catch (cause) {
    if (run !== historyDetailGeneration.value) return
    historyLogError.value = getApiErrorMessage(cause)
  } finally {
    if (run === historyDetailGeneration.value) historyDetailLoading.value = false
  }
}

function changeHistoryTab(tab: FileHistoryTab) {
  if (historyTab.value === tab) return
  historyTab.value = tab
  historyEntryIds.value = []
  historyChanges.value = []
  historyError.value = ''
  historyLogError.value = ''
  if (tab === 'logs') {
    historyLogPage.value = 1
    void loadHistoryLogs()
    return
  }
  void changeHistorySource(tab)
}

function navigateHistory(path: string) {
  if (historyDetailLoading.value || path === historyDirectory.value) return
  historyDirectory.value = path
  historyEntryPage.value = 1
  historyEntryIds.value = []
  void loadHistoryDetail()
}

function changeHistoryEntryPage(page: number) {
  historyEntryPage.value = Math.max(
    1,
    Math.min(historyEntryPageCount.value, page),
  )
  historyEntryIds.value = []
  void loadHistoryDetail()
}

function requestRestoreHistorical(anchor?: HTMLElement) {
  const dialog = document.querySelector<HTMLDialogElement>(
    '.file-history-dialog[open]',
  )
  const anchorTarget =
    anchor ??
    dialog?.querySelector<HTMLElement>('.header-actions button') ??
    undefined
  const entryIds = [...historyEntryIds.value]
  const operation = historyOperation.value
  if (operation && entryIds.length > 0) {
    pendingHistoryRestore.value = {
      operationId: operation.id,
      entryIds,
      source: historySource.value,
      anchor: anchorTarget,
    }
    historyRestoreDialog.value?.show(anchorTarget)
  }
}

async function restoreHistoricalEntries(
  operationId: string,
  entryIds: string[],
  source: 'before' | 'after',
  replace = false,
  anchor?: HTMLElement,
) {
  if (entryIds.length === 0 || working.value) return false
  const expectedRevision = revision.value
  working.value = true
  errorMessage.value = ''
  try {
    const result = await driveApi.restoreHistory(operationId, {
      expectedRevision,
      entryIds,
      source,
      replace,
      reason: t('drive.reasons.restore'),
    })
    revision.value = result.revision
    historyEntryIds.value = []
    successMessage.value = t('drive.history.restoreSuccess')
    await loadEntries()
    void loadHistory(true)
    if (
      historyOperation.value?.id === operationId &&
      historyTab.value === source &&
      historySource.value === source
    ) await loadHistoryDetail()
    return true
  } catch (cause) {
    if (isPathCollision(cause) && !replace) {
      const modal = document.querySelector<HTMLDialogElement>(
        '.file-history-dialog[open]',
      )
      const safeAnchor = anchor ?? modal?.querySelector<HTMLElement>(
        '.header-actions button',
      )
      if (
        historyOpen.value &&
        modal &&
        safeAnchor &&
        modal.contains(safeAnchor) &&
        historyOperation.value?.id === operationId &&
        historySource.value === source &&
        historyTab.value === source &&
        revision.value === expectedRevision
      ) {
        pendingHistoryRestore.value = {
          operationId,
          entryIds: [...entryIds],
          source,
          anchor: safeAnchor,
        }
        historyReplaceDialog.value?.show(safeAnchor)
      }
      errorMessage.value = ''
      return false
    }
    if (isConflict(cause)) {
      historyError.value = t('drive.revisionConflict')
      void loadEntries()
    } else historyError.value = getApiErrorMessage(cause)
    return false
  } finally {
    working.value = false
  }
}

async function confirmReplaceHistorical() {
  const pending = pendingHistoryRestore.value
  pendingHistoryRestore.value = null
  if (!pending) return
  await restoreHistoricalEntries(
    pending.operationId,
    pending.entryIds,
    pending.source,
    true,
    pending.anchor,
  )
}

async function confirmRestoreHistorical() {
  const pending = pendingHistoryRestore.value
  pendingHistoryRestore.value = null
  if (!pending) return
  await restoreHistoricalEntries(
    pending.operationId,
    pending.entryIds,
    pending.source,
    false,
    pending.anchor,
  )
}

async function changeHistoryPage(page: number) {
  historyPage.value = Math.max(
    1,
    Math.min(Math.ceil(historyTotal.value / 20), page),
  )
  historyOperation.value = null
  await loadHistory()
}

/* ── Share management ──────────────────────────────────────────── */

const shareOpen = ref(false)
const shareLoading = ref(false)
const shareError = ref('')
const shareTargets = ref<FileManagerEntry[]>([])
const shareItems = ref<DriveShare[]>([])
const sharePage = ref(1)
const shareTotal = ref(0)
const sharePageSize = 30
const sharePageCount = computed(() =>
  Math.max(1, Math.ceil(shareTotal.value / sharePageSize)),
)
const sharePassword = ref('')
const shareExpiry = ref('')
const shareNewUrl = ref('')
const revokeDialog = ref<InstanceType<typeof ConfirmDialog>>()
const pendingShareTransition = ref<{
  share: DriveShare
  revoked: boolean
} | null>(null)
const passwordBytes = computed(
  () => new TextEncoder().encode(sharePassword.value).length,
)
const sharePasswordInvalid = computed(
  () =>
    Boolean(sharePassword.value) &&
    (sharePassword.value.trim() === '' ||
      passwordBytes.value < 8 ||
      passwordBytes.value > 72),
)

async function loadSharePage() {
  shareLoading.value = true
  shareError.value = ''
  try {
    const result = await driveApi.shares({
      page: sharePage.value,
      pageSize: sharePageSize,
    })
    shareItems.value = result.items.map(normalizeShare)
    shareTotal.value = result.total
    sharePage.value = result.page
  } catch (cause) {
    shareError.value = getApiErrorMessage(cause)
  } finally {
    shareLoading.value = false
  }
}

function frontendShareUrl(url: string) {
  const parsed = new URL(url, window.location.origin)
  return new URL(
    `${parsed.pathname}${parsed.search}${parsed.hash}`,
    window.location.origin,
  ).toString()
}

function normalizeShare(share: DriveShare) {
  return { ...share, url: frontendShareUrl(share.url) }
}

async function openShareDialog(items: FileManagerEntry[] = []) {
  shareTargets.value = [...items]
  shareItems.value = []
  shareTotal.value = 0
  sharePage.value = 1
  sharePassword.value = ''
  shareExpiry.value = ''
  shareNewUrl.value = ''
  shareError.value = ''
  shareOpen.value = true
  await loadSharePage()
}

async function openAllShares() {
  await openShareDialog()
}

async function changeSharePage(page: number) {
  sharePage.value = Math.max(1, Math.min(sharePageCount.value, page))
  await loadSharePage()
}

async function createShare() {
  if (shareTargets.value.length === 0 || sharePasswordInvalid.value) return
  shareLoading.value = true
  shareError.value = ''
  try {
    const result = await driveApi.createShare({
      entryIds: shareTargets.value.map((item) => item.id),
      ...(sharePassword.value ? { password: sharePassword.value } : {}),
      ...(shareExpiry.value
        ? { expiresAt: new Date(shareExpiry.value).toISOString() }
        : {}),
    })
    sharePage.value = 1
    const created = normalizeShare(result)
    shareItems.value = [created, ...shareItems.value].slice(0, sharePageSize)
    shareTotal.value += 1
    shareNewUrl.value = created.url
    sharePassword.value = ''
    shareExpiry.value = ''
  } catch (cause) {
    shareError.value = getApiErrorMessage(cause)
  } finally {
    shareLoading.value = false
  }
}

function requestShareTransition(share: DriveShare, revoked: boolean) {
  pendingShareTransition.value = { share, revoked }
  revokeDialog.value?.show()
}

async function confirmRevoke() {
  const transition = pendingShareTransition.value
  if (!transition) return
  const { share, revoked } = transition
  shareLoading.value = true
  try {
    const updated = await driveApi.setShareRevoked(
      share.id,
      revoked,
      t(revoked ? 'drive.share.revokeReason' : 'drive.share.enableReason'),
    )
    shareItems.value = shareItems.value.map((share) =>
      share.id === updated.id ? { ...share, ...updated } : share,
    )
  } catch (cause) {
    shareError.value = getApiErrorMessage(cause)
  } finally {
    shareLoading.value = false
    pendingShareTransition.value = null
  }
}

function shareExpired(share: DriveShare) {
  return Boolean(
    share.expiresAt && new Date(share.expiresAt).getTime() <= Date.now(),
  )
}

async function copyShareUrl(url: string) {
  shareError.value = ''
  if (await copyText(frontendShareUrl(url))) {
    notify(t('drive.share.copied'), 'success')
  } else {
    shareError.value = t('drive.share.copyFailed')
  }
}

onMounted(() => {
  pageGeneration.value++
  window.addEventListener('hsoj:drive-uploaded', onBackgroundDriveUpload)
  void initialize()
})
onBeforeUnmount(() => {
  window.removeEventListener('hsoj:drive-uploaded', onBackgroundDriveUpload)
  pageGeneration.value++
  loadGeneration.value += 1
  historyListGeneration.value += 1
  historyDetailGeneration.value += 1
})
</script>

<template>
  <section class="page drive-page">
    <header class="drive-heading">
      <div class="drive-title">
        <h1>{{ drive?.name || $t('drive.title') }}</h1>
      </div>
      <div class="drive-heading-actions">
        <button type="button" class="secondary" @click="openAllShares">
          {{ $t('drive.share.manageAll') }}
        </button>
        <button type="button" class="secondary" @click="openHistory">
          {{ $t('drive.history.title') }}
        </button>
        <div class="drive-upload-control">
          <button
            type="button"
            class="primary"
            :disabled="working"
            :aria-expanded="uploadPopoverOpen"
            @click="uploadPopoverOpen = !uploadPopoverOpen"
          >
            {{ $t('drive.upload') }} <span aria-hidden="true">⌄</span>
          </button>
          <div
            v-if="uploadPopoverOpen"
            class="drive-upload-popover"
            role="dialog"
            :aria-label="$t('drive.upload')"
          >
            <div v-if="!uploadMode" class="drive-upload-options">
              <button type="button" @click="chooseUploadMode('direct')">
                <strong>{{ $t('drive.uploadModes.direct') }}</strong>
                <small>{{ $t('drive.uploadModes.directHint') }}</small>
              </button>
              <button type="button" @click="chooseUploadMode('link')">
                <strong>{{ $t('drive.uploadModes.link') }}</strong>
                <small>{{ $t('drive.uploadModes.linkHint') }}</small>
              </button>
              <button type="button" @click="chooseUploadMode('plaintext')">
                <strong>{{ $t('drive.uploadModes.plaintext') }}</strong>
                <small>{{ $t('drive.uploadModes.plaintextHint') }}</small>
              </button>
            </div>
            <form
              v-else
              class="drive-upload-form"
              @submit.prevent="submitUpload"
            >
              <div class="drive-upload-form-heading">
                <strong>{{ $t(`drive.uploadModes.${uploadMode}`) }}</strong>
                <button type="button" class="small-button" @click="resetUpload">
                  {{ $t('common.back') }}
                </button>
              </div>
              <template v-if="uploadMode === 'direct'">
                <input
                  ref="uploadInput"
                  class="sr-only"
                  type="file"
                  multiple
                  @change="addUploadFiles"
                />
                <input
                  ref="folderInput"
                  class="sr-only"
                  type="file"
                  multiple
                  webkitdirectory
                  directory
                  @change="addUploadFiles"
                />
                <div class="drive-upload-pickers">
                  <button
                    type="button"
                    class="secondary"
                    @click="uploadInput?.click()"
                  >
                    {{ $t('drive.uploadModes.chooseFiles') }}
                  </button>
                  <button
                    type="button"
                    class="secondary"
                    @click="folderInput?.click()"
                  >
                    {{ $t('drive.uploadModes.chooseFolder') }}
                  </button>
                </div>
                <ul v-if="uploadFiles.length" class="drive-upload-queue">
                  <li
                    v-for="(file, index) in uploadFiles"
                    :key="`${file.name}:${index}`"
                  >
                    <span :title="file.webkitRelativePath || file.name">{{
                      file.webkitRelativePath || file.name
                    }}</span>
                    <small>{{ (file.size / 1024).toFixed(1) }} KiB</small>
                    <button
                      type="button"
                      :aria-label="
                        $t('drive.uploadModes.removeFile', { name: file.name })
                      "
                      @click="removeUploadFile(index)"
                    >
                      ×
                    </button>
                  </li>
                </ul>
              </template>
              <template v-else-if="uploadMode === 'link'">
                <label>
                  {{ $t('drive.uploadModes.linkLabel') }}
                  <textarea
                    v-model="uploadUrlText"
                    rows="3"
                    :placeholder="$t('drive.uploadModes.linkPlaceholder')"
                  />
                </label>
                <div class="drive-host-guidance">
                  <span>{{ $t('drive.uploadModes.hostGuidance') }}</span>
                  <FileImportDomainLinks />
                </div>
              </template>
              <template v-else>
                <label>
                  {{ $t('drive.fileName') }}
                  <input v-model="uploadTextName" maxlength="255" />
                </label>
                <label>
                  {{ $t('drive.uploadModes.plaintext') }}
                  <textarea v-model="uploadTextContent" rows="5" class="mono" />
                </label>
              </template>
              <p v-if="uploadError" class="drive-form-error" role="alert">
                {{ uploadError }}
              </p>
              <div class="drive-upload-submit-row">
                <button
                  class="primary"
                  type="submit"
                  :disabled="
                    (uploadMode === 'direct' && uploadFiles.length === 0) ||
                    (uploadMode === 'link' &&
                      (!linkUrls.length || invalidLink)) ||
                    (uploadMode === 'plaintext' && !uploadTextName.trim())
                  "
                >
                  {{ $t('common.submit') }}
                </button>
                <button
                  type="button"
                  class="secondary"
                  @click="uploadPopoverOpen = false"
                >
                  {{ $t('common.cancel') }}
                </button>
              </div>
            </form>
          </div>
        </div>
      </div>
    </header>

    <div v-if="errorMessage" class="drive-alert" role="alert">
      <span>{{ errorMessage }}</span>
      <button
        v-if="conflictVisible"
        type="button"
        class="secondary"
        @click="refreshLatest"
      >
        {{ $t('drive.refreshLatest') }}
      </button>
    </div>
    <p v-if="successMessage" class="drive-success" role="status">
      {{ successMessage }}
    </p>

    <div class="drive-toolbar">
      <SearchPanel class="drive-search-panel" embedded @submit="submitSearch">
        <template #search>
          <input
            v-model="searchText"
            type="search"
            :placeholder="$t('drive.search')"
            :aria-label="$t('drive.search')"
          />
          <button type="submit" class="primary">
            {{ $t('common.search') }}
          </button>
        </template>
        <template #below>
          <span class="muted drive-location">{{
            directory || $t('fileManager.root')
          }}</span>
        </template>
      </SearchPanel>
    </div>

    <div class="card drive-manager-card">
      <FileManager
        ref="manager"
        v-model:selected-ids="selectedIds"
        :entries="entries"
        :directory="directory"
        :space="clipboardSpace"
        :loading="loading"
        :busy="working"
        :preserve-order="true"
        :actions-for-entry="actionsForEntry"
        @navigate="navigate"
        @action="onManagerAction"
        @clipboard-mismatch="clipboardMismatch"
        @drop="handleUploadDrop"
      />
      <PaginationBar
        :page="currentPage"
        :pages="pageCount"
        :total="total"
        @update:page="goToPage"
      />
    </div>

    <dialog
      v-if="renameOpen"
      v-modal
      class="drive-dialog"
      @close="renameOpen = false"
    >
      <form @submit.prevent="commitRename">
        <h2>{{ $t('drive.actions.rename') }}</h2>
        <label
          >{{ $t('drive.fileName')
          }}<input v-model="renameName" maxlength="255" autofocus
        /></label>
        <div class="drive-dialog-actions">
          <button type="button" class="secondary" @click="renameOpen = false">
            {{ $t('common.cancel') }}
          </button>
          <button
            type="submit"
            class="primary"
            :disabled="!renameName.trim() || working"
          >
            {{ $t('common.save') }}
          </button>
        </div>
      </form>
    </dialog>

    <dialog
      v-if="mkdirOpen"
      v-modal
      class="drive-dialog"
      @close="mkdirOpen = false"
    >
      <form @submit.prevent="commitMkdir">
        <h2>{{ $t('drive.actions.newFolder') }}</h2>
        <label
          >{{ $t('drive.folderName')
          }}<input v-model="mkdirName" maxlength="255" autofocus
        /></label>
        <div class="drive-dialog-actions">
          <button type="button" class="secondary" @click="mkdirOpen = false">
            {{ $t('common.cancel') }}
          </button>
          <button
            type="submit"
            class="primary"
            :disabled="!mkdirName.trim() || working"
          >
            {{ $t('common.create') }}
          </button>
        </div>
      </form>
    </dialog>

    <dialog
      v-if="moveOpen"
      v-modal
      class="drive-dialog"
      @close="moveOpen = false"
    >
      <form @submit.prevent="commitMove">
        <h2>{{ $t('drive.actions.move') }}</h2>
        <p class="muted">
          {{ $t('drive.moveSelection', { count: moveEntries.length }) }}
        </p>
        <label>
          {{ $t('drive.destination') }}
          <input
            v-model="moveDestination"
            list="drive-move-targets"
            autocomplete="off"
            :placeholder="$t('fileManager.root')"
          />
          <datalist id="drive-move-targets">
            <option
              v-for="target in moveTargets"
              :key="target"
              :value="target"
            />
          </datalist>
        </label>
        <div class="drive-dialog-actions">
          <button type="button" class="secondary" @click="moveOpen = false">
            {{ $t('common.cancel') }}
          </button>
          <button type="submit" class="primary" :disabled="working">
            {{ $t('drive.actions.move') }}
          </button>
        </div>
      </form>
    </dialog>

    <dialog
      v-if="propertiesOpen && propertiesEntry"
      v-modal
      class="drive-dialog"
      @close="propertiesOpen = false"
    >
      <header>
        <h2>{{ $t('drive.actions.properties') }}</h2>
        <button
          type="button"
          class="small-button"
          @click="propertiesOpen = false"
        >
          ×
        </button>
      </header>
      <dl class="drive-properties">
        <dt>{{ $t('fileManager.name') }}</dt>
        <dd>{{ propertiesEntry.name }}</dd>
        <dt>{{ $t('drive.path') }}</dt>
        <dd>{{ propertiesEntry.path }}</dd>
        <dt>{{ $t('drive.kind') }}</dt>
        <dd>{{ $t(`drive.kinds.${propertiesEntry.kind}`) }}</dd>
        <dt>{{ $t('fileManager.size') }}</dt>
        <dd>
          {{
            propertiesEntry.kind === 'directory'
              ? '—'
              : `${propertiesEntry.size} B`
          }}
        </dd>
        <dt>{{ $t('fileManager.created') }}</dt>
        <dd>{{ new Date(propertiesEntry.createdAt).toLocaleString() }}</dd>
        <template v-if="propertiesEntry.contentType"
          ><dt>{{ $t('drive.contentType') }}</dt>
          <dd>{{ propertiesEntry.contentType }}</dd></template
        >
        <template v-if="propertiesEntry.checksum"
          ><dt>{{ $t('drive.checksum') }}</dt>
          <dd class="mono">{{ propertiesEntry.checksum }}</dd></template
        >
      </dl>
    </dialog>

    <dialog
      v-if="shareOpen"
      v-modal
      class="drive-dialog drive-share-dialog"
      @close="shareOpen = false"
    >
      <header>
        <h2>{{ $t('drive.share.title') }}</h2>
        <button
          type="button"
          class="small-button"
          :aria-label="$t('common.close')"
          @click="shareOpen = false"
        >
          ×
        </button>
      </header>
      <p v-if="shareTargets.length" class="muted">
        {{ $t('drive.share.pinned', { count: shareTargets.length }) }}
      </p>
      <p v-else class="muted">{{ $t('drive.share.manageOnly') }}</p>
      <form
        v-if="shareTargets.length"
        class="drive-share-create"
        @submit.prevent="createShare"
      >
        <label>
          {{ $t('drive.share.passwordOptional') }}
          <input
            v-model="sharePassword"
            type="password"
            autocomplete="new-password"
            :placeholder="$t('drive.share.noPassword')"
          />
        </label>
        <p v-if="sharePasswordInvalid" class="drive-form-error">
          {{ $t('drive.share.passwordLength') }}
        </p>
        <label>
          {{ $t('drive.share.expiryOptional') }}
          <input v-model="shareExpiry" type="datetime-local" />
        </label>
        <button
          class="primary"
          type="submit"
          :disabled="
            shareLoading || shareTargets.length === 0 || sharePasswordInvalid
          "
        >
          {{ $t('drive.share.create') }}
        </button>
      </form>
      <p v-if="shareNewUrl" class="drive-share-created" role="status">
        <strong>{{ $t('drive.share.created') }}</strong>
        <input :value="shareNewUrl" readonly aria-label="Share URL" />
        <button
          type="button"
          class="secondary"
          @click="copyShareUrl(shareNewUrl)"
        >
          {{ $t('drive.share.copy') }}
        </button>
        <small>{{ $t('drive.share.passwordNotShown') }}</small>
      </p>
      <p v-if="shareError" class="drive-form-error" role="alert">
        {{ shareError }}
      </p>
      <p v-if="shareLoading" class="muted" role="status">
        {{ $t('common.loading') }}
      </p>
      <h3>{{ $t('drive.share.existing') }}</h3>
      <ul class="drive-share-list">
        <li
          v-for="share in shareItems"
          :key="share.id"
          :class="{ 'drive-share-revoked': share.revoked }"
        >
          <div>
            <strong>{{
              share.passwordRequired
                ? $t('drive.share.passwordProtected')
                : $t('drive.share.publicLink')
            }}</strong>
            <small
              v-for="entry in share.entries"
              :key="entry.entryId"
              class="drive-share-entry"
            >
              {{ entry.path || entry.name
              }}<template v-if="entry.kind === 'directory'">
                ·
                {{
                  $t('drive.share.pinnedFileCount', { count: entry.fileCount })
                }}</template
              >
            </small>
            <small>{{
              $t('drive.share.createdAt', {
                date: new Date(share.createdAt).toLocaleString(),
              })
            }}</small>
            <small class="drive-share-url">{{ share.url }}</small>
            <small v-if="share.expiresAt">{{
              $t('drive.share.expiresAt', {
                date: new Date(share.expiresAt).toLocaleString(),
              })
            }}</small>
            <small v-if="shareExpired(share)" class="drive-share-expired">
              {{ $t('drive.share.expired') }}
            </small>
          </div>
          <div class="drive-share-row-actions">
            <button
              v-if="!share.revoked && !shareExpired(share)"
              type="button"
              class="secondary-action"
              @click="copyShareUrl(share.url)"
            >
              {{ $t('drive.share.copy') }}
            </button>
            <button
              v-if="!share.revoked"
              type="button"
              class="danger"
              :disabled="shareLoading"
              @click="requestShareTransition(share, true)"
            >
              {{ $t('drive.share.revoke') }}
            </button>
            <button
              v-if="share.revoked"
              type="button"
              class="secondary-action"
              :disabled="shareLoading || shareExpired(share)"
              :title="
                shareExpired(share)
                  ? $t('drive.share.expiredCannotEnable')
                  : undefined
              "
              @click="requestShareTransition(share, false)"
            >
              {{ $t('drive.share.enable') }}
            </button>
            <span v-if="share.revoked" class="muted">{{
              $t('drive.share.revoked')
            }}</span>
          </div>
        </li>
        <li v-if="!shareLoading && shareItems.length === 0" class="muted">
          {{ $t('drive.share.empty') }}
        </li>
      </ul>
      <div v-if="shareTotal > sharePageSize" class="drive-history-paging">
        <button
          type="button"
          class="secondary-action"
          :disabled="sharePage <= 1 || shareLoading"
          @click="changeSharePage(sharePage - 1)"
        >
          {{ $t('drive.history.previous') }}
        </button>
        <span>{{ sharePage }} / {{ sharePageCount }} · {{ shareTotal }}</span>
        <button
          type="button"
          class="secondary-action"
          :disabled="sharePage >= sharePageCount || shareLoading"
          @click="changeSharePage(sharePage + 1)"
        >
          {{ $t('drive.history.next') }}
        </button>
      </div>
    </dialog>

    <ConfirmDialog
      ref="deleteDialog"
      :title="$t('drive.actions.delete')"
      :message="$t('drive.confirmDelete', { count: pendingDelete.length })"
      :confirm-label="$t('drive.actions.delete')"
      danger
      @confirm="confirmDelete"
      @cancel="pendingDelete = []"
    />
    <ConfirmDialog
      ref="revokeDialog"
      :title="
        $t(
          pendingShareTransition?.revoked
            ? 'drive.share.revoke'
            : 'drive.share.enable',
        )
      "
      :message="
        $t(
          pendingShareTransition?.revoked
            ? 'drive.share.revokeConfirm'
            : 'drive.share.enableConfirm',
        )
      "
      :confirm-label="
        $t(
          pendingShareTransition?.revoked
            ? 'drive.share.revoke'
            : 'drive.share.enable',
        )
      "
      :danger="pendingShareTransition?.revoked ?? false"
      @confirm="confirmRevoke"
      @cancel="pendingShareTransition = null"
    />
    <ConfirmDialog
      ref="replaceDialog"
      :title="$t('drive.replace.title')"
      :message="$t('drive.replace.message')"
      :confirm-label="$t('drive.replace.confirm')"
      danger
      @confirm="confirmReplace"
      @cancel="replaceRequest = null"
    />
    <FileHistoryDialog
      :open="historyOpen"
      :title="$t('drive.history.title')"
      :items="historyFileItems"
      :selected-id="historyOperation?.id ?? null"
      :page="historyPage"
      :page-count="historyPageCount"
      :list-loading="historyListLoading"
      :tab="historyTab"
      :detail-loading="historyDetailLoading"
      :error="historyListError || historyError || historyLogError"
      :changes="historyChanges"
      :log-page="historyLogPage"
      :log-page-count="historyLogPageCount"
      :snapshot-entries="historySnapshotEntries"
      :directory="historyDirectory"
      :space="`${clipboardSpace}:history`"
      :selected-ids="historyEntryIds"
      :busy="working"
      preserve-order
      :snapshot-page="historyEntryPage"
      :snapshot-page-count="historyEntryPageCount"
      :snapshot-total="historyEntryTotal"
      :restore-label="$t('drive.history.restoreSelected')"
      @close="historyOpen = false"
      @select="(id) => { const item = historyItems.find((candidate) => candidate.id === id); if (item) void selectHistoryOperation(item) }"
      @page="changeHistoryPage"
      @tab="changeHistoryTab"
      @log-page="(page) => { historyLogPage = page; void loadHistoryLogs() }"
      @snapshot-page="changeHistoryEntryPage"
      @navigate="navigateHistory"
      @update:selected-ids="historyEntryIds = $event"
      @restore="requestRestoreHistorical"
      @retry="historyListError ? loadHistory() : historyTab === 'logs' ? loadHistoryLogs() : historyOperation ? loadHistoryDetail() : loadHistory()"
    >
      <ConfirmDialog
        ref="historyRestoreDialog"
        :title="$t('drive.history.restoreSelected')"
        :message="$t('drive.history.restoreConfirm', { count: pendingHistoryRestore?.entryIds.length ?? 0 })"
        :confirm-label="$t('drive.history.restoreSelected')"
        @confirm="confirmRestoreHistorical"
        @cancel="pendingHistoryRestore = null"
      />
      <ConfirmDialog
        ref="historyReplaceDialog"
        :title="$t('drive.replace.title')"
        :message="$t('drive.replace.message')"
        :confirm-label="$t('drive.replace.confirm')"
        danger
        @confirm="confirmReplaceHistorical"
        @cancel="pendingHistoryRestore = null"
      />
    </FileHistoryDialog>
  </section>
</template>

<style scoped>
.drive-page {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.drive-heading,
.drive-heading-actions,
.drive-upload-form-heading,
.drive-dialog-actions,
.drive-upload-submit-row,
.drive-upload-pickers,
.drive-share-row-actions,
.drive-history-paging {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
.drive-heading {
  gap: 16px;
}
.drive-title h1 {
  margin-bottom: 0;
}
.drive-heading-actions {
  justify-content: flex-end;
}
.drive-upload-control {
  position: relative;
}
.drive-upload-popover {
  position: absolute;
  z-index: 100;
  top: calc(100% + 8px);
  right: 0;
  width: min(390px, calc(100vw - 24px));
  max-height: min(78vh, 720px);
  overflow: auto;
  padding: 12px;
  border: 1px solid var(--border);
  border-radius: 10px;
  color: var(--text);
  background: var(--surface-raised);
  box-shadow: var(--shadow, 0 10px 36px #0003);
}
.drive-upload-options,
.drive-upload-form,
.drive-upload-form label,
.drive-dialog form,
.drive-dialog label,
.drive-share-create {
  display: flex;
  flex-direction: column;
  gap: 9px;
}
.drive-upload-options button {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 3px;
  padding: 10px;
  border: 0;
  border-radius: 6px;
  color: inherit;
  background: transparent;
  text-align: left;
  cursor: pointer;
}
.drive-upload-options button:hover {
  background: var(--surface-muted);
}
.drive-upload-options small,
.drive-upload-queue small,
.drive-share-list small {
  color: var(--text-muted);
}
.drive-share-url {
  overflow-wrap: anywhere;
}
.drive-upload-form-heading {
  align-items: center;
}
.drive-upload-form label,
.drive-dialog label {
  font-size: 13px;
}
.drive-upload-form textarea {
  width: 100%;
  resize: vertical;
}
.drive-upload-pickers {
  justify-content: flex-start;
  flex-wrap: wrap;
}
.drive-upload-queue,
.drive-share-list {
  list-style: none;
  margin: 0;
  padding: 0;
}
.drive-upload-queue {
  max-height: 180px;
  overflow: auto;
}
.drive-upload-queue li {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto;
  gap: 8px;
  align-items: center;
  min-width: 0;
  padding: 4px 0;
  border-bottom: 1px solid var(--border);
}
.drive-upload-queue li span {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.drive-upload-queue button {
  flex: none;
  padding: 2px 6px;
  border: 0;
  background: transparent;
  color: var(--text-muted);
}
.drive-upload-form progress {
  width: 100%;
}
.drive-host-guidance {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
  align-items: center;
  font-size: 12px;
  color: var(--text-muted);
}
.drive-upload-submit-row {
  justify-content: flex-end;
}
.drive-form-error,
.drive-alert {
  color: var(--danger, #c92a2a);
}
.drive-alert {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 14px;
  border: 1px solid color-mix(in srgb, currentColor 24%, transparent);
  border-radius: 8px;
  background: color-mix(in srgb, currentColor 5%, var(--surface));
}
.drive-success {
  margin: 0;
  color: var(--success, #2b8a3e);
}
.drive-toolbar {
  width: 100%;
}
.drive-search-panel {
  width: 100%;
}
.drive-location {
  font-size: 13px;
  overflow-wrap: anywhere;
}
.drive-manager-card {
  overflow: hidden;
  padding: 0;
}
.drive-manager-card :deep(.pagination-bar) {
  padding: 10px;
}
.drive-dialog {
  width: min(520px, calc(100vw - 28px));
  max-height: 88dvh;
  overflow: auto;
  padding: 20px;
  border: 1px solid var(--border);
  border-radius: 12px;
  color: var(--text);
  background: var(--surface);
  box-shadow: 0 20px 70px #0006;
}
.drive-dialog::backdrop {
  background: #0008;
}
.drive-dialog > header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
}
.drive-dialog h2 {
  margin: 0 0 12px;
}
.drive-dialog-actions {
  justify-content: flex-end;
  margin-top: 12px;
}
.drive-properties {
  display: grid;
  grid-template-columns: 140px minmax(0, 1fr);
  gap: 8px 14px;
  overflow-wrap: anywhere;
}
.drive-properties dt {
  color: var(--text-muted);
}
.drive-properties dd {
  margin: 0;
}
.drive-share-dialog {
  width: min(650px, calc(100vw - 28px));
}
.drive-share-dialog > header {
  margin-bottom: 8px;
}
.drive-share-dialog h2,
.drive-share-dialog h3 {
  margin: 0;
}
.drive-share-create {
  padding: 12px 0;
  border-block: 1px solid var(--border);
}
.drive-share-created {
  display: grid;
  grid-template-columns: 1fr auto;
  align-items: center;
  gap: 8px;
  padding: 10px;
  border-radius: 8px;
  background: var(--surface-muted);
}
.drive-share-created strong,
.drive-share-created small {
  grid-column: 1 / -1;
}
.drive-share-created small {
  color: var(--text-muted);
}
.drive-share-created input {
  min-width: 0;
}
.drive-share-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 8px;
}
.drive-share-list li {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  padding: 10px;
  border: 1px solid var(--border);
  border-radius: 8px;
}
.drive-share-list li > div:first-child {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}
.drive-share-revoked {
  opacity: 0.65;
}
@media (max-width: 760px) {
  .drive-heading {
    align-items: flex-start;
    flex-direction: column;
  }
  .drive-heading-actions {
    width: 100%;
    justify-content: flex-end;
  }
}
@media (max-width: 460px) {
  .drive-share-list li {
    align-items: flex-start;
    flex-direction: column;
  }
}
</style>
