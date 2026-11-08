<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { isAxiosError } from 'axios'
import ConfirmDialog from '../../../shared/components/ConfirmDialog.vue'
import IconButton from '../../../shared/components/IconButton.vue'
import FileManager from '../../file-manager/FileManager.vue'
import { getApiErrorMessage } from '../../../shared/api/http'
import { notify } from '../../../shared/notifications/notifications'
import {
  createProblemFilesApi,
  type ProblemFileChange,
  type ProblemFileEntry,
} from '../problem-files-api'
import { useProblemEditorSession } from '../editor-session'
import {
  problemFileManagerEntries,
  problemPathsForSelection,
} from '../problem-file-tree'
import type { ProblemRevision } from '../types'

const props = defineProps<{ open: boolean; slug: string }>()
const emit = defineEmits<{ close: []; restored: [] }>()
const { t } = useI18n()
const api = createProblemFilesApi(useProblemEditorSession())
const dialog = ref<HTMLDialogElement>()
const entries = ref<(ProblemRevision & { fileCount: number })[]>([])
const files = ref<ProblemFileEntry[]>([])
const changes = ref<ProblemFileChange[]>([])
const selected = ref<ProblemRevision>()
const loading = ref(false)
const restoring = ref(false)
const error = ref('')
const page = ref(1)
const total = ref(0)
const source = ref<'before' | 'after'>('after')
const directory = ref('')
const selectedIds = ref<string[]>([])
const restoreConfirm = ref<InstanceType<typeof ConfirmDialog>>()
const replacePrompt = ref<InstanceType<typeof ConfirmDialog>>()
let pendingReplace: { revisionId: string; paths: string[] } | null = null
let requestId = 0
let detailId = 0

const snapshotEntries = computed(() =>
  problemFileManagerEntries(files.value, directory.value),
)
const totalPages = computed(() => Math.max(1, Math.ceil(total.value / 20)))

async function inspect(
  entry: ProblemRevision,
  requestedSource: 'before' | 'after' = 'after',
) {
  const run = ++detailId
  selected.value = entry
  source.value = requestedSource
  directory.value = ''
  selectedIds.value = []
  error.value = ''
  try {
    const result = await api.historyFiles(props.slug, entry.id, requestedSource)
    if (run !== detailId || !props.open) return
    files.value = result.items
    changes.value = result.changes
  } catch (cause) {
    if (run === detailId) error.value = getApiErrorMessage(cause)
  }
}

async function load() {
  const run = ++requestId
  loading.value = true
  error.value = ''
  try {
    const result = await api.history(props.slug, page.value)
    if (run !== requestId || !props.open) return
    entries.value = result.items
    total.value = result.total
    const current = selected.value
    const stillVisible =
      current && entries.value.find((entry) => entry.id === current.id)
    if (stillVisible) await inspect(stillVisible, source.value)
    else if (entries.value[0]) await inspect(entries.value[0])
    else {
      selected.value = undefined
      files.value = []
      changes.value = []
    }
  } catch (cause) {
    if (run === requestId) error.value = getApiErrorMessage(cause)
  } finally {
    if (run === requestId) loading.value = false
  }
}

function turn(delta: number) {
  page.value += delta
  void load()
}

function navigate(path: string) {
  directory.value = path
  selectedIds.value = []
}

function selectedPaths() {
  return problemPathsForSelection(selectedIds.value, snapshotEntries.value)
}

function requestRestore() {
  if (selectedIds.value.length > 0) restoreConfirm.value?.show()
}

async function restore(replace = false) {
  const revisionId = selected.value?.id
  const paths = selectedPaths()
  if (!revisionId || paths.length === 0 || restoring.value) return
  restoring.value = true
  try {
    await api.restoreFiles(props.slug, revisionId, {
      paths,
      source: source.value,
      replace,
      reason: t('fileHistory.selectedRestoreReason'),
    })
    selectedIds.value = []
    notify(t('problemFiles.restoreSelectedDone'), 'success')
    emit('restored')
    await load()
  } catch (cause) {
    if (
      !replace &&
      isAxiosError(cause) &&
      cause.response?.status === 409 &&
      cause.response?.data?.error?.code === 'path_exists'
    ) {
      pendingReplace = { revisionId, paths }
      replacePrompt.value?.show()
    } else error.value = getApiErrorMessage(cause)
  } finally {
    restoring.value = false
  }
}

async function confirmReplace() {
  const pending = pendingReplace
  pendingReplace = null
  if (!pending) return
  // Keep the selected snapshot explicit in case the user changed it while the
  // confirmation dialog was open.
  if (pending.revisionId !== selected.value?.id) return
  await restore(true)
}

watch(
  [() => props.open, () => props.slug],
  async ([open]) => {
    if (open) {
      page.value = 1
      selected.value = undefined
      await nextTick()
      dialog.value?.showModal()
      void load()
    } else {
      requestId++
      detailId++
      dialog.value?.close()
    }
  },
  { immediate: true },
)
</script>

<template>
  <dialog
    ref="dialog"
    :aria-label="t('fileHistory.title')"
    class="file-history-dialog"
    @cancel.prevent="emit('close')"
    @click="
      (event) => {
        if (event.target === dialog) emit('close')
      }
    "
  >
    <header>
      <h2>{{ t('fileHistory.title') }}</h2>
      <div class="header-actions">
        <div v-if="selected" class="restore-actions">
          <span>{{
            t('problemFiles.restoreSelected', { count: selectedIds.length })
          }}</span>
          <button
            type="button"
            class="primary"
            :disabled="selectedIds.length === 0 || restoring"
            @click="requestRestore"
          >
            {{
              t('problemFiles.restoreSelected', { count: selectedIds.length })
            }}
          </button>
        </div>
        <IconButton @click="emit('close')" />
      </div>
    </header>
    <p v-if="error" role="alert">
      {{ error }}
      <button type="button" @click="load">{{ t('common.retry') }}</button>
    </p>
    <p v-if="loading" role="status">{{ t('common.loading') }}</p>
    <div class="history-layout">
      <nav :aria-label="t('fileHistory.title')">
        <button
          v-for="entry in entries"
          :key="entry.id"
          type="button"
          :class="{ active: selected?.id === entry.id }"
          @click="inspect(entry)"
        >
          <strong
            >#{{ entry.revisionNo }} ·
            {{
              t(`fileHistory.actions.${entry.action.replace('files_', '')}`)
            }}</strong
          >
          <span
            >{{ t('fileHistory.fileCount', { count: entry.fileCount }) }} ·
            {{ entry.reason }}</span
          >
          <small>{{ new Date(entry.createdAt).toLocaleString() }}</small>
        </button>
        <div class="pages">
          <IconButton
            icon="previous"
            :disabled="page <= 1 || loading"
            @click="turn(-1)"
          />
          <span>{{ page }} / {{ totalPages }}</span>
          <IconButton
            icon="next"
            :disabled="page >= totalPages || loading"
            @click="turn(1)"
          />
        </div>
      </nav>
      <section v-if="selected">
        <h3>#{{ selected.revisionNo }}</h3>
        <div
          class="snapshot-switch"
          role="group"
          :aria-label="t('fileHistory.snapshotSource')"
        >
          <button
            type="button"
            :aria-pressed="source === 'before'"
            @click="inspect(selected!, 'before')"
          >
            {{ t('problemFiles.restoreSourceBefore') }}
          </button>
          <button
            type="button"
            :aria-pressed="source === 'after'"
            @click="inspect(selected!, 'after')"
          >
            {{ t('problemFiles.restoreSourceAfter') }}
          </button>
        </div>
        <ul class="file-changes">
          <li v-for="(change, index) in changes" :key="index">
            {{ t(`fileHistory.kinds.${change.kind}`) }} ·
            {{ change.before?.path }}
            <span v-if="change.before && change.after"> → </span
            >{{ change.after?.path }}
          </li>
        </ul>
        <FileManager
          v-model:selected-ids="selectedIds"
          :entries="snapshotEntries"
          :directory="directory"
          :space="`problem-history:${slug}:${selected.id}:${source}`"
          density="compact"
          :loading="loading"
          :busy="restoring"
          selection-only
          @navigate="navigate"
        />
      </section>
    </div>
    <ConfirmDialog
      ref="restoreConfirm"
      :title="t('problemFiles.restoreSelected', { count: selectedIds.length })"
      :message="
        t('problemFiles.restoreSelectedConfirm', { count: selectedIds.length })
      "
      :confirm-label="
        t('problemFiles.restoreSelected', { count: selectedIds.length })
      "
      @confirm="restore()"
    />
    <ConfirmDialog
      ref="replacePrompt"
      :title="t('problemFiles.restoreReplace')"
      :message="t('problemFiles.restoreReplaceHint')"
      :confirm-label="t('common.confirm')"
      danger
      @confirm="confirmReplace"
      @cancel="pendingReplace = null"
    />
  </dialog>
</template>

<style scoped>
.file-history-dialog[open] {
  width: min(1100px, 95vw);
  height: min(760px, 88dvh);
  max-height: 90dvh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  padding: 20px;
  border: 1px solid var(--border);
  border-radius: 10px;
  color: var(--text);
  background: var(--surface);
  box-shadow: 0 20px 80px #0007;
}
.file-history-dialog::backdrop {
  background: #0009;
}
.file-history-dialog > header {
  position: sticky;
  top: 0;
  z-index: 2;
  flex: none;
  background: var(--surface);
}
.file-history-dialog > p {
  flex: none;
}
header,
.header-actions,
.pages,
.restore-actions,
.snapshot-switch {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
.history-layout {
  display: grid;
  grid-template-columns: minmax(190px, 30%) minmax(0, 1fr);
  flex: 1;
  min-height: 0;
  gap: 20px;
  overflow: hidden;
}
.history-layout > nav {
  min-width: 0;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-gutter: stable;
}
.history-layout > section {
  display: flex;
  min-width: 0;
  min-height: 0;
  flex-direction: column;
  overflow: hidden;
}
.history-layout > section > h3,
.snapshot-switch,
.file-changes,
.restore-actions {
  flex: none;
}
.history-layout > section :deep(.file-manager) {
  min-height: 0;
  flex: 1;
  overflow: auto;
  overscroll-behavior: contain;
}
.history-layout > nav .pages {
  position: sticky;
  bottom: 0;
  z-index: 1;
  background: var(--surface);
}
nav > button {
  display: grid;
  flex-shrink: 0;
  overflow-wrap: anywhere;
  width: 100%;
  gap: 4px;
  padding: 10px;
  border: 0;
  text-align: left;
  background: transparent;
}
nav > button:focus-visible {
  background: var(--primary-soft);
  box-shadow: inset 3px 0 var(--primary);
}
nav > button.active {
  background: var(--primary-soft);
  color: var(--primary);
}
nav > button:not(.active):hover:not(:focus-visible) {
  background: var(--primary-soft-hover);
}
.file-changes {
  max-height: min(110px, 15dvh);
  overflow: auto;
  overscroll-behavior: contain;
  padding: 0;
  list-style: none;
}
.file-changes li {
  padding: 4px 0;
  border-bottom: 1px solid var(--border);
  overflow-wrap: anywhere;
}
.snapshot-switch {
  justify-content: flex-start;
  margin: 8px 0;
}
.snapshot-switch button[aria-pressed='true'] {
  color: var(--primary);
  background: var(--primary-soft);
}
.restore-actions {
  justify-content: flex-end;
  margin-top: 12px;
}
@media (max-width: 700px) {
  .file-history-dialog {
    width: 95vw;
    height: 90dvh;
    max-height: 90dvh;
    padding: 14px;
  }
  .file-history-dialog > header {
    flex-wrap: wrap;
  }
  .file-history-dialog > header h2 {
    flex: 1 1 auto;
  }
  .file-history-dialog > header .header-actions {
    flex: 1 1 100%;
    justify-content: space-between;
  }
  .history-layout {
    display: flex;
    flex-direction: column;
  }
  .history-layout > nav {
    max-height: 25dvh;
    flex: none;
    border-bottom: 1px solid var(--border);
  }
  .history-layout > section {
    flex: 1;
  }
}
</style>
