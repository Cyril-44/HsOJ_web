<script setup lang="ts">
import { computed, nextTick, ref, shallowRef, watch } from 'vue'
import { isAxiosError } from 'axios'
import { useI18n } from 'vue-i18n'
import { problemApi } from '../api'
import type { ProblemFileEntry } from '../problem-files-api'
import { problemFileManagerEntries } from '../problem-file-tree'
import type {
  LocalizedContent,
  ProblemEditorSnapshot,
  ProblemHistorySection,
  SectionRevision,
} from '../types'
import type {
  FileHistoryChange,
  FileHistorySnapshotSource,
  FileHistoryTab,
} from '../../file-manager/file-history'
import FileManager from '../../file-manager/FileManager.vue'
import ConfirmDialog from '../../../shared/components/ConfirmDialog.vue'
import HistoryRestoreAction from './HistoryRestoreAction.vue'
import IconButton from '../../../shared/components/IconButton.vue'
import { getApiErrorMessage } from '../../../shared/api/http'
import { notify } from '../../../shared/notifications/notifications'
import StatementRenderer from './StatementRenderer.vue'

const sections: ProblemHistorySection[] = [
  'statement',
  'config',
  'testdata',
  'acl',
]
const props = defineProps<{
  open: boolean
  problem: ProblemEditorSnapshot | null
  slug: string
  restoringId?: string
  restoreFiles?: (
    revision: SectionRevision,
    options: {
      paths: string[]
      source: FileHistorySnapshotSource
      replace: boolean
      reason: string
    },
  ) => Promise<void>
}>()
const emit = defineEmits<{
  close: []
  restore: [
    section: ProblemHistorySection,
    revision: SectionRevision,
    reason: string,
  ]
}>()
const { t } = useI18n()
const dialog = ref<HTMLDialogElement>()
const section = ref<ProblemHistorySection>('statement')
const pages = ref<Record<ProblemHistorySection, number>>({
  statement: 1,
  config: 1,
  testdata: 1,
  acl: 1,
})
const totals = ref<Record<ProblemHistorySection, number>>({
  statement: 0,
  config: 0,
  testdata: 0,
  acl: 0,
})
const items = ref<SectionRevision[]>([])
const detail = ref<SectionRevision>()
const selectedId = ref('')
const loading = ref(false)
const error = ref('')
let generation = 0
let inspection = 0
const page = computed(() => pages.value[section.value])
const total = computed(() => totals.value[section.value])
const sectionLabel = (value: ProblemHistorySection) => {
  if (value === 'statement') return t('problem.statement')
  if (value === 'config') return t('problemEditor.editorTabs.config')
  if (value === 'testdata') return t('problemEditor.editorTabs.testdata')
  return t('problemEditor.editorTabs.grants')
}
const branches = computed(() =>
  Array.isArray(detail.value?.data.branches)
    ? (detail.value.data.branches as LocalizedContent[])
    : [],
)
const selectedBranch = ref('')
const branchContent = computed(
  () =>
    branches.value.find((item) => item.branch === selectedBranch.value) ??
    branches.value[0],
)

const fileTab = ref<FileHistoryTab>('after')
const fileDirectory = ref('')
const selectedFilePaths = ref<string[]>([])
const fileRestoring = ref(false)
const fileRestoreConfirm = ref<InstanceType<typeof ConfirmDialog> | null>(null)
const fileReplaceConfirm = ref<InstanceType<typeof ConfirmDialog> | null>(null)
const pendingFileRestore = shallowRef<{
  revision: SectionRevision
  source: FileHistorySnapshotSource
  paths: string[]
  anchor?: HTMLElement
} | null>(null)

const afterFiles = computed<ProblemFileEntry[]>(() =>
  Array.isArray(detail.value?.data.files)
    ? (detail.value.data.files as ProblemFileEntry[])
    : [],
)
const beforeFiles = computed<ProblemFileEntry[]>(() =>
  Array.isArray(detail.value?.data.beforeFiles)
    ? (detail.value.data.beforeFiles as ProblemFileEntry[])
    : [],
)
const fileChanges = computed<FileHistoryChange[]>(() =>
  Array.isArray(detail.value?.data.changes)
    ? (detail.value.data.changes as FileHistoryChange[])
    : [],
)
const snapshotSource = computed<FileHistorySnapshotSource>(() =>
  fileTab.value === 'before' ? 'before' : 'after',
)
const activeSnapshotFiles = computed(() =>
  fileTab.value === 'before' ? beforeFiles.value : afterFiles.value,
)
const snapshotEntries = computed(() =>
  problemFileManagerEntries(activeSnapshotFiles.value, fileDirectory.value),
)
const currentDirSelectedIds = computed(() => {
  const chosen = new Set(selectedFilePaths.value)
  return snapshotEntries.value
    .filter((entry) => chosen.has(entry.path))
    .map((entry) => entry.id)
})
const normalizedSelectedPaths = computed(() => {
  const sorted = [...new Set(selectedFilePaths.value)].sort()
  const roots: string[] = []
  for (const path of sorted) {
    if (
      !roots.some(
        (parent) => path === parent || path.startsWith(`${parent}/`),
      )
    )
      roots.push(path)
  }
  return roots
})
const selectedFileCount = computed(() => normalizedSelectedPaths.value.length)

function switchFileTab(next: FileHistoryTab) {
  if (fileTab.value === next) return
  const sourceChanged =
    (fileTab.value === 'before') !== (next === 'before') && next !== 'logs'
  fileTab.value = next
  if (next !== 'logs') {
    fileDirectory.value = ''
    if (sourceChanged) selectedFilePaths.value = []
  }
}

function updateDirSelection(ids: string[]) {
  const selectedSet = new Set(ids)
  const currentDirPaths = new Set(
    snapshotEntries.value.map((entry) => entry.path),
  )
  const kept = selectedFilePaths.value.filter(
    (path) => !currentDirPaths.has(path),
  )
  const added = snapshotEntries.value
    .filter((entry) => selectedSet.has(entry.id))
    .map((entry) => entry.path)
  selectedFilePaths.value = [...new Set([...kept, ...added])]
}

function navigateFileDirectory(nextDir: string) {
  fileDirectory.value = nextDir
  selectedFilePaths.value = []
}

function selectVisibleFiles() {
  const visibleIds = snapshotEntries.value.map((entry) => entry.id)
  const allSelected =
    visibleIds.length > 0 &&
    visibleIds.every((id) => currentDirSelectedIds.value.includes(id))
  updateDirSelection(allSelected ? [] : visibleIds)
}

function requestSelectedFileRestore(event?: MouseEvent) {
  const revision = detail.value
  const paths = normalizedSelectedPaths.value
  if (!revision || !paths.length || !props.restoreFiles) return
  const anchor =
    event?.currentTarget instanceof HTMLElement
      ? event.currentTarget
      : undefined
  pendingFileRestore.value = {
    revision,
    source: snapshotSource.value,
    paths,
    anchor,
  }
  fileRestoreConfirm.value?.show(anchor)
}

async function executeFileRestore(replace = false) {
  const context = pendingFileRestore.value
  if (!context || !props.restoreFiles || fileRestoring.value) return
  fileRestoring.value = true
  error.value = ''
  try {
    await props.restoreFiles(context.revision, {
      paths: context.paths,
      source: context.source,
      replace,
      reason: t('fileHistory.selectedRestoreReason'),
    })
    pendingFileRestore.value = null
    selectedFilePaths.value = []
    notify(t('problemFiles.restoreSelectedDone'), 'success')
    await load()
  } catch (cause) {
    if (
      !replace &&
      isAxiosError(cause) &&
      cause.response?.status === 409 &&
      cause.response?.data?.error?.code === 'path_exists'
    ) {
      pendingFileRestore.value = context
      fileReplaceConfirm.value?.show(context.anchor)
      return
    }
    error.value = getApiErrorMessage(cause)
  } finally {
    fileRestoring.value = false
  }
}

async function inspect(id: string) {
  const request = ++inspection
  selectedId.value = id
  fileDirectory.value = ''
  selectedFilePaths.value = []
  pendingFileRestore.value = null
  try {
    const value = await problemApi.sectionHistoryDetail(
      props.slug,
      section.value,
      id,
    )
    if (request !== inspection || !props.open) return
    detail.value = value
    selectedBranch.value = branches.value[0]?.branch ?? ''
  } catch (cause) {
    if (request === inspection) error.value = getApiErrorMessage(cause)
  }
}
async function load() {
  const request = ++generation
  loading.value = true
  error.value = ''
  try {
    const result = await problemApi.sectionHistory(props.slug, section.value, {
      page: page.value,
      pageSize: 20,
    })
    if (request !== generation || !props.open) return
    items.value = result.items
    totals.value[section.value] = result.total
    const current = result.items.find((item) => item.id === selectedId.value)
    if (current) await inspect(current.id)
    else if (result.items[0]) await inspect(result.items[0].id)
    else {
      selectedId.value = ''
      detail.value = undefined
    }
  } catch (cause) {
    if (request === generation) error.value = getApiErrorMessage(cause)
  } finally {
    if (request === generation) loading.value = false
  }
}
function selectSection(value: ProblemHistorySection) {
  if (section.value === value) return
  inspection++
  items.value = []
  section.value = value
  selectedId.value = ''
  detail.value = undefined
  fileTab.value = 'after'
  fileDirectory.value = ''
  selectedFilePaths.value = []
  pendingFileRestore.value = null
  void load()
}
function turn(delta: number) {
  pages.value[section.value] += delta
  void load()
}
watch(
  [() => props.open, () => props.slug],
  async ([open]) => {
    if (open) {
      pages.value = { statement: 1, config: 1, testdata: 1, acl: 1 }
      await nextTick()
      if (!dialog.value?.open) dialog.value?.showModal()
      void load()
    } else {
      generation++
      inspection++
      fileTab.value = 'after'
      fileDirectory.value = ''
      selectedFilePaths.value = []
      pendingFileRestore.value = null
      dialog.value?.close()
    }
  },
  { immediate: true },
)
watch(
  () => props.problem?.sectionVersions?.[section.value],
  () => {
    if (props.open) void load()
  },
)
</script>

<template>
  <dialog
    ref="dialog"
    :aria-label="t('problemEditor.historyToggle')"
    class="revision-drawer"
    @cancel.prevent="emit('close')"
    @click="
      (event) => {
        if (event.target === dialog) emit('close')
      }
    "
  >
    <header class="history-header">
      <h2>{{ t('problemEditor.historyToggle') }}</h2>
      <IconButton @click="emit('close')" />
    </header>
    <nav class="history-tabs" role="tablist" aria-label="修订区段">
      <button
        v-for="item in sections"
        :key="item"
        type="button"
        role="tab"
        :aria-selected="section === item"
        @click="selectSection(item)"
      >
        {{ sectionLabel(item) }}
      </button>
    </nav>
    <p v-if="error" role="alert">
      {{ error }}
      <button type="button" @click="load">{{ t('common.retry') }}</button>
    </p>
    <div class="history-columns">
      <nav aria-label="修订列表" class="history-list">
        <button
          v-for="item in items"
          :key="item.id"
          type="button"
          :class="{ active: item.id === selectedId }"
          @click="inspect(item.id)"
        >
          <strong>#{{ item.version }}</strong
          ><span>{{ item.reason }}</span
          ><small>{{ new Date(item.createdAt).toLocaleString() }}</small>
        </button>
        <div class="history-pages">
          <IconButton
            icon="previous"
            :disabled="page <= 1 || loading"
            @click="turn(-1)"
          /><span>{{ page }} / {{ Math.max(1, Math.ceil(total / 20)) }}</span
          ><IconButton
            icon="next"
            :disabled="page * 20 >= total || loading"
            @click="turn(1)"
          />
        </div>
      </nav>
      <section v-if="detail" class="history-preview">
        <header class="history-actions">
          <strong>{{ sectionLabel(section) }} #{{ detail.version }}</strong>
          <HistoryRestoreAction
            :key="`${section}:${detail.id}`"
            :revision="detail.version"
            :disabled="
              loading || detail.id !== selectedId || Boolean(restoringId)
            "
            :auto-reason="`恢复${sectionLabel(section)}修订 #${detail.version}`"
            @run="emit('restore', section, detail!, $event)"
          />
        </header>
        <div class="history-preview-body">
          <template v-if="section === 'statement'">
            <select
              v-if="branches.length > 1"
              v-model="selectedBranch"
              aria-label="题面分支"
            >
              <option
                v-for="item in branches"
                :key="item.branch"
                :value="item.branch"
              >
                {{ item.branch }}
              </option>
            </select>
            <StatementRenderer
              v-if="branchContent"
              :content="branchContent"
              :attachment-scope="{ slug, editor: true }"
            />
            <pre v-else>{{ JSON.stringify(detail.data, null, 2) }}</pre>
          </template>
          <template v-else-if="section === 'testdata'">
            <div class="history-files-section">
              <div class="history-files-toolbar">
                <div
                  class="history-snapshot-switch"
                  role="group"
                  :aria-label="t('fileHistory.snapshotSource')"
                >
                  <button
                    type="button"
                    :aria-pressed="fileTab === 'after'"
                    @click="switchFileTab('after')"
                  >
                    {{ t('fileHistory.after') }}
                  </button>
                  <button
                    type="button"
                    :aria-pressed="fileTab === 'before'"
                    @click="switchFileTab('before')"
                  >
                    {{ t('fileHistory.before') }}
                  </button>
                  <button
                    type="button"
                    :aria-pressed="fileTab === 'logs'"
                    @click="switchFileTab('logs')"
                  >
                    {{ t('fileHistory.logs') }}
                  </button>
                </div>
                <div
                  v-if="fileTab !== 'logs' && restoreFiles"
                  class="history-files-actions"
                >
                  <span class="muted">{{
                    t('fileHistory.selectedCount', {
                      count: selectedFileCount,
                    })
                  }}</span>
                  <button
                    type="button"
                    class="primary"
                    :disabled="
                      selectedFileCount === 0 ||
                      loading ||
                      fileRestoring ||
                      detail.id !== selectedId ||
                      Boolean(restoringId)
                    "
                    @click="requestSelectedFileRestore"
                  >
                    {{
                      t('problemFiles.restoreSelected', {
                        count: selectedFileCount,
                      })
                    }}
                  </button>
                </div>
              </div>
              <ul
                v-if="fileTab === 'logs'"
                class="history-file-changes"
                aria-live="polite"
              >
                <li v-for="(change, index) in fileChanges" :key="index">
                  <strong>{{ t(`fileHistory.kinds.${change.kind}`) }}</strong>
                  <span v-if="change.before?.path">{{
                    change.before.path
                  }}</span>
                  <span
                    v-if="change.before?.path && change.after?.path"
                    aria-hidden="true"
                  >
                    →
                  </span>
                  <span v-if="change.after?.path">{{ change.after.path }}</span>
                </li>
                <li
                  v-if="!loading && fileChanges.length === 0"
                  class="muted"
                >
                  {{ t('fileHistory.emptyLogs') }}
                </li>
              </ul>
              <template v-else>
                <FileManager
                  v-if="activeSnapshotFiles.length > 0 || loading"
                  :entries="snapshotEntries"
                  :directory="fileDirectory"
                  :space="`problem-history:${slug}:${detail.id}:${snapshotSource}`"
                  :selected-ids="currentDirSelectedIds"
                  :loading="loading"
                  :busy="loading || fileRestoring || Boolean(restoringId)"
                  selection-only
                  checkboxes
                  density="compact"
                  @navigate="navigateFileDirectory"
                  @update:selected-ids="updateDirSelection"
                >
                  <template #toolbar>
                    <button
                      type="button"
                      class="secondary"
                      :disabled="
                        snapshotEntries.length === 0 ||
                        loading ||
                        fileRestoring
                      "
                      @click="selectVisibleFiles"
                    >
                      {{ t('fileHistory.selectVisible') }}
                    </button>
                  </template>
                </FileManager>
                <p v-else class="muted history-files-empty">
                  {{ t('fileHistory.emptySnapshot') }}
                </p>
              </template>
            </div>
            <p>Testdata revision: {{ detail.data.testdataRevisionId }}</p>
            <p>File manifest: {{ detail.data.fileManifestId }}</p>
            <pre>{{
              JSON.stringify(detail.data.draft ?? detail.data, null, 2)
            }}</pre>
          </template>
          <pre v-else>{{ JSON.stringify(detail.data, null, 2) }}</pre>
        </div>
      </section>
    </div>
    <ConfirmDialog
      ref="fileRestoreConfirm"
      :title="
        t('problemFiles.restoreSelected', {
          count: pendingFileRestore?.paths.length ?? 0,
        })
      "
      :message="
        t('problemFiles.restoreSelectedConfirm', {
          count: pendingFileRestore?.paths.length ?? 0,
        })
      "
      :confirm-label="
        t('problemFiles.restoreSelected', {
          count: pendingFileRestore?.paths.length ?? 0,
        })
      "
      @confirm="executeFileRestore(false)"
      @cancel="pendingFileRestore = null"
    />
    <ConfirmDialog
      ref="fileReplaceConfirm"
      :title="t('problemFiles.restoreReplace')"
      :message="t('problemFiles.restoreReplaceHint')"
      :confirm-label="t('common.confirm')"
      danger
      @confirm="executeFileRestore(true)"
      @cancel="pendingFileRestore = null"
    />
  </dialog>
</template>

<style scoped>
.revision-drawer {
  position: fixed;
  inset: 0 0 0 auto;
  width: min(1100px, 96vw);
  height: 100dvh;
  max-height: 100dvh;
  max-width: 100vw;
  margin: 0;
  padding: 20px;
  border: 0;
  box-sizing: border-box;
  color: var(--text);
  background: var(--surface);
  box-shadow: -8px 0 30px #0004;
  overflow: hidden;
  overscroll-behavior: contain;
}
.revision-drawer[open] {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.revision-drawer::backdrop {
  background: #0009;
}
.history-header,
.history-actions,
.history-pages,
.history-tabs {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.history-header,
.history-tabs,
.revision-drawer > p {
  flex: none;
}
.revision-drawer > p {
  margin: 0;
}
.history-header h2 {
  margin: 0;
  font-size: 1.1rem;
}
.history-tabs {
  justify-content: start;
  border-bottom: 1px solid var(--border);
}
.history-tabs button {
  border: 0;
  border-radius: 0;
  border-bottom: 3px solid transparent;
  padding: 10px 14px;
  color: var(--muted);
  background: transparent;
  cursor: pointer;
}
.history-tabs button[aria-selected='true'] {
  border-bottom-color: var(--primary);
  color: var(--primary);
}
.history-columns {
  display: grid;
  grid-template-columns: minmax(200px, 27%) minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
  flex: 1;
  min-height: 0;
  gap: 20px;
}
.history-list,
.history-preview-body {
  min-width: 0;
  min-height: 0;
  overflow: auto;
  overscroll-behavior: contain;
  scrollbar-gutter: stable;
}
.history-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.history-list > button {
  display: grid;
  flex-shrink: 0;
  width: 100%;
  overflow-wrap: anywhere;
  gap: 4px;
  text-align: left;
  padding: 10px;
  border: 0;
  border-radius: 6px;
  color: inherit;
  background: transparent;
  cursor: pointer;
  transition:
    background-color 140ms,
    box-shadow 140ms;
}
.history-list > button.active {
  background: var(--primary-soft);
  color: var(--primary);
}
.history-list > button:focus-visible {
  background: var(--primary-soft);
  box-shadow: inset 3px 0 var(--primary);
}
.history-list > button:not(.active):hover:not(:focus-visible) {
  background: var(--primary-soft-hover);
}
.history-list small {
  opacity: 0.65;
}
.history-pages {
  position: sticky;
  bottom: 0;
  flex-shrink: 0;
  margin-top: auto;
  padding: 8px 0;
  background: var(--surface);
}
.history-preview {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}
.history-actions {
  flex: none;
  padding-bottom: 10px;
  border-bottom: 1px solid var(--border);
}
.history-preview-body {
  flex: 1;
  padding-top: 14px;
}
.history-files-section {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-bottom: 14px;
  padding: 12px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface-raised, var(--surface));
}
.history-files-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
}
.history-snapshot-switch {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 4px;
  padding: 2px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--surface-muted);
}
.history-snapshot-switch button {
  padding: 4px 10px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--muted);
  font-size: 12px;
  cursor: pointer;
}
.history-snapshot-switch button[aria-pressed='true'] {
  background: var(--surface);
  color: var(--primary);
  font-weight: 600;
  box-shadow: 0 1px 2px #0002;
}
.history-files-actions {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  font-size: 12px;
}
.history-file-changes {
  margin: 0;
  padding: 8px 12px;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 6px;
  border-radius: 6px;
  background: var(--surface-muted);
  font-size: 13px;
}
.history-file-changes li {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 6px;
  overflow-wrap: anywhere;
}
.history-files-empty {
  margin: 4px 0;
  font-size: 13px;
}
pre {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  padding: 0.75rem;
  border-radius: 8px;
  background: var(--surface-muted);
}
@media (max-width: 700px) {
  .revision-drawer {
    width: 100vw;
    padding: 12px;
  }
  .history-columns {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: minmax(0, 30%) minmax(0, 1fr);
    gap: 12px;
  }
}
</style>
