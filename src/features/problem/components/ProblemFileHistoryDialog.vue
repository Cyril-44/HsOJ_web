<script setup lang="ts">
import { computed, nextTick, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { isAxiosError } from 'axios'
import ConfirmDialog from '../../../shared/components/ConfirmDialog.vue'
import FileHistoryDialog from '../../file-manager/FileHistoryDialog.vue'
import type {
  FileHistoryChange,
  FileHistoryItem,
  FileHistorySnapshotSource,
  FileHistoryTab,
} from '../../file-manager/file-history'
import { getApiErrorMessage } from '../../../shared/api/http'
import { notify } from '../../../shared/notifications/notifications'
import {
  createProblemFilesApi,
  type ProblemFileEntry,
} from '../problem-files-api'
import { useProblemEditorSession } from '../editor-session'
import {
  problemFileManagerEntries,
  problemPathsForSelection,
} from '../problem-file-tree'
import type { SectionRevision } from '../types'

const props = defineProps<{ open: boolean; slug: string }>()
const emit = defineEmits<{ close: []; restored: [] }>()
const { t } = useI18n()
const api = createProblemFilesApi(useProblemEditorSession())
const entries = ref<SectionRevision[]>([])
const files = ref<ProblemFileEntry[]>([])
const changes = ref<FileHistoryChange[]>([])
const selected = ref<SectionRevision>()
const listLoading = ref(false)
const detailLoading = ref(false)
const restoring = ref(false)
const error = ref('')
const page = ref(1)
const total = ref(0)
const source = ref<FileHistorySnapshotSource>('after')
const tab = ref<FileHistoryTab>('after')
const directory = ref('')
const selectedIds = ref<string[]>([])
const restoreConfirm = ref<InstanceType<typeof ConfirmDialog>>()
const replacePrompt = ref<InstanceType<typeof ConfirmDialog>>()
type RestoreContext = {
  slug: string
  revisionId: string
  source: FileHistorySnapshotSource
  paths: string[]
  anchor?: HTMLElement
}
const restoreContext = shallowRef<RestoreContext | null>(null)
let listGeneration = 0
let detailGeneration = 0
let modalGeneration = 0
let errorView: 'list' | 'detail' = 'list'
let detailReadyFor = ''

const snapshotEntries = computed(() =>
  problemFileManagerEntries(files.value, directory.value),
)
const pageCount = computed(() => Math.max(1, Math.ceil(total.value / 20)))
const items = computed<FileHistoryItem[]>(() =>
  entries.value.map((entry) => ({
    id: entry.id,
    revision: entry.version,
    actionLabel: t('problemEditor.editorTabs.testdata'),
    reason: entry.reason,
    createdAt: entry.createdAt,
  })),
)

function clearDetail() {
  files.value = []
  changes.value = []
  directory.value = ''
  selectedIds.value = []
}

async function inspect(
  entry: SectionRevision,
  requestedTab: FileHistoryTab = tab.value,
) {
  if (requestedTab === 'logs' && detailReadyFor === entry.id) {
    tab.value = 'logs'
    source.value = 'after'
    directory.value = ''
    selectedIds.value = []
    return
  }
  const run = ++detailGeneration
  selected.value = entry
  tab.value = requestedTab
  source.value = requestedTab === 'before' ? 'before' : 'after'
  clearDetail()
  error.value = ''
  detailLoading.value = true
  try {
    // The API returns the operation's full change set alongside either snapshot.
    // Fetching the other side of the same operation is the only source for Logs.
    const result = await api.historyFiles(props.slug, entry.id, source.value)
    if (run !== detailGeneration || !props.open) return
    files.value = result.items
    detailReadyFor = entry.id
    changes.value = result.changes.map((change) => ({
      kind: change.kind,
      ...(change.before ? { before: { path: change.before.path } } : {}),
      ...(change.after ? { after: { path: change.after.path } } : {}),
    }))
  } catch (cause) {
    if (run === detailGeneration && props.open) {
      errorView = 'detail'
      detailReadyFor = ''
      error.value = getApiErrorMessage(cause)
    }
  } finally {
    if (run === detailGeneration) detailLoading.value = false
  }
}

async function loadList() {
  const run = ++listGeneration
  listLoading.value = true
  error.value = ''
  try {
    const result = await api.history(props.slug, page.value)
    if (run !== listGeneration || !props.open) return
    entries.value = result.items
    total.value = result.total
    const current =
      selected.value &&
      entries.value.find((entry) => entry.id === selected.value?.id)
    if (current) await inspect(current, tab.value)
    else if (entries.value[0]) await inspect(entries.value[0], 'after')
    else {
      selected.value = undefined
      clearDetail()
    }
  } catch (cause) {
    if (run === listGeneration && props.open) {
      errorView = 'list'
      error.value = getApiErrorMessage(cause)
    }
  } finally {
    if (run === listGeneration) listLoading.value = false
  }
}

function changeTab(value: FileHistoryTab) {
  if (!selected.value || value === tab.value) return
  // Logs needs the same operation history detail; Before/After select their own manifest.
  void inspect(selected.value, value)
}
function changePage(value: number) {
  if (value < 1 || value > pageCount.value || value === page.value) return
  page.value = value
  void loadList()
}
function navigate(path: string) {
  directory.value = path
  selectedIds.value = []
}
function updateSelected(ids: string[]) {
  selectedIds.value = ids
}
function requestRestore(target?: HTMLElement | Event) {
  const paths = problemPathsForSelection(
    selectedIds.value,
    snapshotEntries.value,
  )
  const anchor =
    target instanceof HTMLElement
      ? target
      : target instanceof Event && target.currentTarget instanceof HTMLElement
        ? target.currentTarget
        : undefined
  if (!selected.value || !paths.length || !anchor) return
  restoreContext.value = {
    slug: props.slug,
    revisionId: selected.value.id,
    source: source.value,
    paths,
    anchor,
  }
  restoreConfirm.value?.show(anchor)
}

async function performRestore(context: RestoreContext, replace = false) {
  if (!context.paths.length || restoring.value) return
  restoring.value = true
  const modalAtStart = modalGeneration
  try {
    await api.restoreFiles(context.slug, context.revisionId, {
      paths: context.paths,
      source: context.source,
      replace,
      reason: t('fileHistory.selectedRestoreReason'),
    })
    const isCurrent =
      props.open &&
      props.slug === context.slug &&
      modalGeneration === modalAtStart
    if (isCurrent) {
      emit('restored')
      notify(t('problemFiles.restoreSelectedDone'), 'success')
      selectedIds.value = []
      await loadList()
    }
  } catch (cause) {
    const isCurrent =
      props.open &&
      props.slug === context.slug &&
      modalGeneration === modalAtStart
    if (
      !replace &&
      isAxiosError(cause) &&
      cause.response?.status === 409 &&
      cause.response?.data?.error?.code === 'path_exists'
    ) {
      if (
        isCurrent &&
        context.anchor?.isConnected &&
        context.anchor.closest('dialog[open]')
      ) {
        restoreContext.value = context
        replacePrompt.value?.show(context.anchor)
      }
    } else if (isCurrent) error.value = getApiErrorMessage(cause)
  } finally {
    restoring.value = false
  }
}
function confirmRestore() {
  if (restoreContext.value) void performRestore(restoreContext.value)
}
function confirmReplace() {
  if (restoreContext.value) void performRestore(restoreContext.value, true)
}
function retry() {
  if (
    error.value &&
    errorView === 'detail' &&
    selected.value &&
    !detailLoading.value
  )
    void inspect(selected.value, tab.value)
  else void loadList()
}

watch(
  [() => props.open, () => props.slug],
  async ([open]) => {
    modalGeneration++
    listGeneration++
    detailGeneration++
    error.value = ''
    restoreContext.value = null
    detailReadyFor = ''
    if (open) {
      page.value = 1
      selected.value = undefined
      entries.value = []
      clearDetail()
      await nextTick()
      void loadList()
    } else {
      entries.value = []
      selected.value = undefined
      clearDetail()
    }
  },
  { immediate: true },
)
</script>

<template>
  <FileHistoryDialog
    :open="open"
    :title="t('fileHistory.title')"
    :items="items"
    :selected-id="selected?.id ?? ''"
    :page="page"
    :page-count="pageCount"
    :list-loading="listLoading"
    :tab="tab"
    :detail-loading="detailLoading"
    :error="error"
    :changes="changes"
    :log-page="1"
    :log-page-count="1"
    :snapshot-entries="snapshotEntries"
    :directory="directory"
    :space="`problem-history:${slug}:${selected?.id ?? ''}:${source}`"
    :selected-ids="selectedIds"
    :busy="restoring"
    :preserve-order="false"
    :snapshot-page="1"
    :snapshot-page-count="1"
    :snapshot-total="files.length"
    :restore-label="
      t('problemFiles.restoreSelected', { count: selectedIds.length })
    "
    @close="emit('close')"
    @select="
      (id) => {
        const entry = entries.find((item) => item.id === id)
        if (entry) void inspect(entry, tab)
      }
    "
    @page="changePage"
    @tab="changeTab"
    @log-page="() => undefined"
    @snapshot-page="() => undefined"
    @navigate="navigate"
    @update:selected-ids="updateSelected"
    @restore="requestRestore"
    @retry="retry"
  >
    <ConfirmDialog
      ref="restoreConfirm"
      :title="
        t('problemFiles.restoreSelected', {
          count: restoreContext?.paths.length ?? 0,
        })
      "
      :message="
        t('problemFiles.restoreSelectedConfirm', {
          count: restoreContext?.paths.length ?? 0,
        })
      "
      :confirm-label="
        t('problemFiles.restoreSelected', {
          count: restoreContext?.paths.length ?? 0,
        })
      "
      @confirm="confirmRestore"
      @cancel="restoreContext = null"
    />
    <ConfirmDialog
      ref="replacePrompt"
      :title="t('problemFiles.restoreReplace')"
      :message="t('problemFiles.restoreReplaceHint')"
      :confirm-label="t('common.confirm')"
      danger
      @confirm="confirmReplace"
      @cancel="restoreContext = null"
    />
  </FileHistoryDialog>
</template>
