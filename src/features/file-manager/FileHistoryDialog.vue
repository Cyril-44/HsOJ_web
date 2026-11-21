<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import IconButton from '../../shared/components/IconButton.vue'
import type { ContextMenuItem } from '../../shared/components/ContextMenu.vue'
import FileManager from './FileManager.vue'
import type { FileManagerEntry } from './types'
import type { FileHistoryChange, FileHistoryItem, FileHistoryTab } from './file-history'

const props = withDefaults(
  defineProps<{
    open: boolean
    title: string
    items: FileHistoryItem[]
    selectedId?: string | null
    page: number
    pageCount: number
    listLoading?: boolean
    tab: FileHistoryTab
    detailLoading?: boolean
    error?: string
    changes?: FileHistoryChange[]
    logPage?: number
    logPageCount?: number
    snapshotEntries: FileManagerEntry[]
    directory: string
    space: string
    selectedIds: string[]
    busy?: boolean
    preserveOrder?: boolean
    snapshotPage?: number
    snapshotPageCount?: number
    snapshotTotal?: number
    restoreLabel?: string
  }>(),
  {
    selectedId: null,
    listLoading: false,
    detailLoading: false,
    error: '',
    changes: () => [],
    logPage: 1,
    logPageCount: 1,
    busy: false,
    preserveOrder: false,
    snapshotPage: 1,
    snapshotPageCount: 1,
    snapshotTotal: 0,
    restoreLabel: '',
  },
)
const emit = defineEmits<{
  close: []
  select: [id: string]
  page: [page: number]
  tab: [tab: FileHistoryTab]
  logPage: [page: number]
  snapshotPage: [page: number]
  navigate: [path: string]
  'update:selectedIds': [ids: string[]]
  restore: [anchor?: HTMLElement]
  retry: []
}>()

const { t } = useI18n()
const dialog = ref<HTMLDialogElement>()
const restoreButton = ref<HTMLButtonElement>()
const selectedItem = computed(() => props.items.find((item) => item.id === props.selectedId))
const entryActions = (entry: FileManagerEntry | null): ContextMenuItem[] =>
  entry
    ? [{ key: 'restore', label: props.restoreLabel || t('fileHistory.restoreSelected') }]
    : []
function onFileAction(key: string) {
  if (key === 'restore') emit('restore', restoreButton.value)
}
function selectVisible() {
  const visible = props.snapshotEntries.map((entry) => entry.id)
  const allSelected = visible.length > 0 && visible.every((id) => props.selectedIds.includes(id))
  emit(
    'update:selectedIds',
    allSelected
      ? props.selectedIds.filter((id) => !visible.includes(id))
      : [...new Set([...props.selectedIds, ...visible])],
  )
}
function closeFromBackdrop(event: MouseEvent) {
  const rect = dialog.value?.getBoundingClientRect()
  if (
    event.target === dialog.value &&
    rect &&
    (event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom)
  )
    emit('close')
}
function restore(event: MouseEvent) {
  emit('restore', event.currentTarget instanceof HTMLElement ? event.currentTarget : undefined)
}
function validDate(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString()
}

watch(
  () => props.open,
  async (open) => {
    await nextTick()
    if (open && !dialog.value?.open) dialog.value?.showModal()
    else if (!open && dialog.value?.open) dialog.value.close()
  },
  { immediate: true, flush: 'post' },
)
</script>

<template>
  <dialog
    ref="dialog"
    class="file-history-dialog"
    :aria-label="title"
    @cancel.prevent="emit('close')"
    @click="closeFromBackdrop"
  >
    <header>
      <h2>{{ title }}</h2>
      <div class="header-actions">
        <IconButton
          :aria-label="t('common.close')"
          @click="emit('close')"
        />
      </div>
    </header>
    <p
      v-if="listLoading && items.length === 0"
      class="loading-status"
      role="status"
    >
      {{ t('common.loading') }}
    </p>
    <p
      v-if="error"
      class="history-error"
      role="alert"
    >
      {{ error }} <button
        type="button"
        @click="emit('retry')"
      >
        {{ t('common.retry') }}
      </button>
    </p>
    <div class="history-layout">
      <nav :aria-label="t('fileHistory.title')">
        <button
          v-for="item in items"
          :key="item.id"
          type="button"
          :class="{ active: selectedId === item.id }"
          :aria-current="selectedId === item.id ? 'true' : undefined"
          @click="emit('select', item.id)"
        >
          <strong>#{{ item.revision }} · {{ item.actionLabel }}</strong>
          <span>
            <template v-if="item.fileCount !== undefined">{{ t('fileHistory.fileCount', { count: item.fileCount }) }}</template><template v-if="item.reason">{{ item.fileCount !== undefined ? ' · ' : '' }}{{ item.reason }}</template>
          </span>
          <small>{{ validDate(item.createdAt) }}</small>
        </button>
        <p
          v-if="!listLoading && items.length === 0"
          class="empty-history"
        >
          {{ t('fileHistory.emptyHistory') }}
        </p>
        <div
          class="pages history-pages"
          :aria-label="t('fileHistory.historyPages')"
        >
          <IconButton
            icon="previous"
            :aria-label="t('fileHistory.previous')"
            :disabled="page <= 1 || listLoading"
            @click="emit('page', page - 1)"
          />
          <span>{{ page }} / {{ Math.max(1, pageCount) }}</span>
          <IconButton
            icon="next"
            :aria-label="t('fileHistory.next')"
            :disabled="page >= pageCount || listLoading"
            @click="emit('page', page + 1)"
          />
        </div>
      </nav>
      <section>
        <template v-if="selectedId">
          <div class="detail-heading">
            <h3>#{{ selectedItem?.revision }} · {{ selectedItem?.actionLabel }}</h3>
            <p v-if="selectedItem?.reason">
              {{ selectedItem.reason }}
            </p>
          </div>
          <div
            class="snapshot-switch"
            role="group"
            :aria-label="t('fileHistory.snapshotSource')"
          >
            <button
              type="button"
              :aria-pressed="tab === 'before'"
              @click="emit('tab', 'before')"
            >
              {{ t('fileHistory.before') }}
            </button>
            <button
              type="button"
              :aria-pressed="tab === 'after'"
              @click="emit('tab', 'after')"
            >
              {{ t('fileHistory.after') }}
            </button>
            <button
              type="button"
              :aria-pressed="tab === 'logs'"
              @click="emit('tab', 'logs')"
            >
              {{ t('fileHistory.logs') }}
            </button>
          </div>
          <template v-if="tab === 'logs'">
            <ul
              class="file-changes"
              aria-live="polite"
            >
              <li
                v-for="(change, index) in changes"
                :key="index"
              >
                <strong>{{ t(`fileHistory.kinds.${change.kind}`) }}</strong>
                <span v-if="change.before?.path">{{ change.before.path }}</span>
                <span
                  v-if="change.before?.path && change.after?.path"
                  aria-hidden="true"
                > → </span>
                <span v-if="change.after?.path">{{ change.after.path }}</span>
              </li>
              <li
                v-if="!detailLoading && changes.length === 0"
                class="empty-logs"
              >
                {{ t('fileHistory.emptyLogs') }}
              </li>
            </ul>
            <div
              v-if="logPageCount > 1"
              class="pages log-pages"
            >
              <IconButton
                icon="previous"
                :aria-label="t('fileHistory.previous')"
                :disabled="logPage <= 1 || detailLoading"
                @click="emit('logPage', logPage - 1)"
              />
              <span>{{ logPage }} / {{ logPageCount }}</span>
              <IconButton
                icon="next"
                :aria-label="t('fileHistory.next')"
                :disabled="logPage >= logPageCount || detailLoading"
                @click="emit('logPage', logPage + 1)"
              />
            </div>
          </template>
          <template v-else>
            <FileManager
              :selected-ids="selectedIds"
              :entries="snapshotEntries"
              :directory="directory"
              :space="space"
              :loading="detailLoading"
              :busy="busy || detailLoading"
              :preserve-order="preserveOrder"
              selection-only
              density="compact"
              :actions-for-entry="entryActions"
              @update:selected-ids="emit('update:selectedIds', $event)"
              @navigate="emit('navigate', $event)"
              @action="onFileAction"
            >
              <template #toolbar>
                <button
                  type="button"
                  :disabled="snapshotEntries.length === 0 || busy || detailLoading"
                  @click="selectVisible"
                >
                  {{ t('fileHistory.selectVisible') }}
                </button>
              </template>
            </FileManager>
            <div
              v-if="snapshotPageCount > 1"
              class="pages snapshot-pages"
            >
              <IconButton
                icon="previous"
                :aria-label="t('fileHistory.previous')"
                :disabled="snapshotPage <= 1 || detailLoading"
                @click="emit('snapshotPage', snapshotPage - 1)"
              />
              <span>{{ snapshotPage }} / {{ snapshotPageCount }} · {{ snapshotTotal }}</span>
              <IconButton
                icon="next"
                :aria-label="t('fileHistory.next')"
                :disabled="snapshotPage >= snapshotPageCount || detailLoading"
                @click="emit('snapshotPage', snapshotPage + 1)"
              />
            </div>
          </template>
          <div
            v-if="tab !== 'logs'"
            class="detail-footer"
          >
            <span>{{ t('fileHistory.selectedCount', { count: selectedIds.length }) }}</span>
            <button
              ref="restoreButton"
              type="button"
              class="primary"
              :disabled="selectedIds.length === 0 || busy || detailLoading"
              @click="restore"
            >
              {{ restoreLabel || t('fileHistory.restoreSelected') }}
            </button>
          </div>
        </template>
        <p
          v-else-if="!listLoading"
          class="empty-history"
        >
          {{ t('fileHistory.emptyHistory') }}
        </p>
        <p
          v-if="detailLoading"
          class="loading"
          role="status"
        >
          {{ t('common.loading') }}
        </p>
      </section>
    </div>
    <slot v-if="open" />
  </dialog>
</template>

<style scoped>
.file-history-dialog[open] {
  display: flex;
  flex-direction: column;
  width: min(1100px, 95vw);
  height: min(760px, 88dvh);
  max-height: 90dvh;
  overflow: hidden;
  padding: 20px;
  border: 1px solid var(--border);
  border-radius: 10px;
  color: var(--text);
  background: var(--surface);
  box-shadow: 0 20px 80px #0007;
}
.file-history-dialog::backdrop { background: #0009; }
.file-history-dialog > header,
.header-actions,
.pages,
.snapshot-switch,
.snapshot-tools,
.detail-footer { display: flex; align-items: center; gap: 10px; }
.file-history-dialog > header { position: sticky; top: 0; z-index: 2; flex: none; justify-content: space-between; background: var(--surface); }
.file-history-dialog > header h2 { min-width: 0; margin: 0; }
.header-actions { justify-content: flex-end; }
.history-layout { display: grid; grid-template-columns: minmax(190px, 30%) minmax(0, 1fr); flex: 1; min-height: 0; gap: 20px; overflow: hidden; }
.history-layout > nav { min-width: 0; min-height: 0; overflow-y: auto; overscroll-behavior: contain; scrollbar-gutter: stable; }
.history-layout > section { display: flex; min-width: 0; min-height: 0; flex-direction: column; overflow: hidden; }
.history-layout > nav > button { display: grid; flex-shrink: 0; width: 100%; gap: 4px; padding: 10px; border: 0; overflow-wrap: anywhere; text-align: left; color: inherit; background: transparent; }
.history-layout > nav > button:focus-visible { background: var(--primary-soft); box-shadow: inset 3px 0 var(--primary); }
.history-layout > nav > button.active { color: var(--primary); background: var(--primary-soft); }
.history-layout > nav > button:not(.active):hover:not(:focus-visible) { background: var(--primary-soft-hover); }
.history-layout > nav small, .history-reason { color: var(--muted); }
.history-pages { position: sticky; bottom: 0; z-index: 1; justify-content: space-between; padding: 6px; background: var(--surface); }
.detail-heading { flex: none; }
.detail-heading h3 { margin: 4px 0; }
.detail-heading p { margin: 0; color: var(--muted); }
.snapshot-switch { flex: none; justify-content: flex-start; margin: 8px 0; }
.snapshot-switch button {
  padding: 7px 12px;
  border: 1px solid var(--border);
  border-radius: 6px;
  color: var(--muted);
  background: var(--surface-muted, transparent);
}
.snapshot-switch button:hover:not([aria-pressed='true']) { background: var(--primary-soft-hover); }
.snapshot-switch button[aria-pressed='true'] {
  border-color: var(--primary);
  color: var(--primary);
  background: var(--primary-soft);
  box-shadow: inset 0 -2px var(--primary);
}
.detail-footer { flex: none; justify-content: flex-end; margin: 6px 0; }
.history-layout > section :deep(.file-manager) { min-height: 0; flex: 1; overflow: auto; overscroll-behavior: contain; }
.file-changes { flex: 1; min-height: 0; overflow: auto; overscroll-behavior: contain; margin: 0; padding: 0; list-style: none; }
.file-changes li { display: flex; flex-wrap: wrap; gap: 6px; padding: 8px 4px; border-bottom: 1px solid var(--border); overflow-wrap: anywhere; }
.file-changes li strong { flex: 0 0 90px; }
.detail-footer { justify-content: flex-end; margin-top: 10px; }
.empty-history, .empty-logs { padding: 12px; color: var(--muted); }
.history-error, .loading-status { flex: none; }
.loading { position: absolute; right: 24px; bottom: 12px; }
@media (max-width: 700px) {
  .file-history-dialog[open] { width: 95vw; height: 90dvh; max-height: 90dvh; padding: 14px; }
  .file-history-dialog > header { flex-wrap: nowrap; }
  .file-history-dialog > header h2 { flex: 1 1 auto; }
  .header-actions { flex: 0 0 auto; justify-content: flex-end; }
  .history-layout { display: flex; flex-direction: column; }
  .history-layout > nav { max-height: 25dvh; flex: none; border-bottom: 1px solid var(--border); }
  .history-layout > section { flex: 1; }
}
</style>
