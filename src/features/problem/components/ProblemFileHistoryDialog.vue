<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { getApiErrorMessage } from '../../../shared/api/http'
import ConfirmDialog from '../../../shared/components/ConfirmDialog.vue'
import { notify } from '../../../shared/notifications/notifications'
import {
  problemFilesApi,
  type ProblemFileHistoryEntry,
  type ProblemFileHistoryDetail,
} from '../problem-files-api'

const props = defineProps<{ slug: string; open: boolean }>()
const emit = defineEmits<{ close: []; restored: [] }>()
const { t, locale } = useI18n()
const formatDateTime = (value: string) =>
  new Date(value).toLocaleString(locale.value)
const dialog = ref<HTMLDialogElement>()
const confirmation = ref<InstanceType<typeof ConfirmDialog>>()
const entries = ref<ProblemFileHistoryEntry[]>([])
const detail = ref<ProblemFileHistoryDetail>()
const selected = ref('')
const head = ref(0)
const cursor = ref<number>()
const loading = ref(false)
const loadingDetail = ref(false)
const restoring = ref(false)
const reason = ref('')
const error = ref('')
let generation = 0
let detailGeneration = 0

async function load(more = false) {
  const current = ++generation
  const slug = props.slug
  loading.value = true
  error.value = ''
  try {
    const page = await problemFilesApi.history(
      slug,
      more ? cursor.value : undefined,
    )
    if (current !== generation || !props.open) return
    if (more && page.currentRevision !== head.value) {
      await load()
      return
    }
    if (!more) {
      detailGeneration++
      detail.value = undefined
      selected.value = ''
    }
    entries.value = [
      ...new Map(
        [...(more ? entries.value : []), ...page.items].map((entry) => [
          entry.id,
          entry,
        ]),
      ).values(),
    ]
    head.value = page.currentRevision
    cursor.value = page.nextCursor
  } catch (cause) {
    if (current === generation) error.value = getApiErrorMessage(cause)
  } finally {
    if (current === generation) loading.value = false
  }
}
async function inspect(entry: ProblemFileHistoryEntry) {
  const current = ++detailGeneration
  selected.value = entry.id
  detail.value = undefined
  loadingDetail.value = true
  reason.value = t('fileHistory.reason', { revision: entry.revision })
  error.value = ''
  try {
    const result = await problemFilesApi.historyDetail(props.slug, entry.id)
    if (current === detailGeneration && props.open) detail.value = result
  } catch (cause) {
    if (current === detailGeneration) error.value = getApiErrorMessage(cause)
  } finally {
    if (current === detailGeneration) loadingDetail.value = false
  }
}
async function restore() {
  if (!detail.value || restoring.value || !reason.value.trim()) return
  const current = generation
  restoring.value = true
  error.value = ''
  try {
    await problemFilesApi.restore(
      props.slug,
      detail.value.entry.id,
      head.value,
      reason.value.trim(),
    )
    if (current !== generation || !props.open) return
    emit('restored')
    notify(t('fileHistory.restored'), 'success')
    selected.value = ''
    detail.value = undefined
    await load()
  } catch (cause) {
    if (current === generation) error.value = getApiErrorMessage(cause)
  } finally {
    restoring.value = false
  }
}
function close() {
  if (!restoring.value) emit('close')
}
watch(
  () => [props.open, props.slug] as const,
  async ([open]) => {
    generation++
    detailGeneration++
    detail.value = undefined
    selected.value = ''
    entries.value = []
    cursor.value = undefined
    if (!open) {
      dialog.value?.close()
      return
    }
    await nextTick()
    if (!props.open) return
    if (!dialog.value?.open) dialog.value?.showModal()
    void load()
  },
  { immediate: true },
)
onBeforeUnmount(() => {
  generation++
  detailGeneration++
  dialog.value?.close()
})
</script>

<template>
  <Teleport to="body">
    <dialog
      ref="dialog"
      class="files-history-dialog"
      :aria-label="t('fileHistory.title')"
      @cancel.prevent="close"
    >
      <header class="history-heading">
        <div>
          <h2>{{ t('fileHistory.title') }}</h2>
          <p class="muted">{{ t('fileHistory.hint') }}</p>
        </div>
        <button
          type="button"
          class="secondary"
          :disabled="restoring"
          @click="close"
        >
          {{ t('common.close') }}
        </button>
      </header>
      <p v-if="error" class="history-error" role="alert">{{ error }}</p>
      <div class="history-controls">
        <span class="muted">{{
          t('fileHistory.current', { revision: head })
        }}</span>
        <button
          class="small-button"
          type="button"
          :disabled="loading || restoring"
          @click="load()"
        >
          {{ t('fileHistory.refresh') }}
        </button>
      </div>
      <p v-if="loading && !entries.length" role="status">
        {{ t('common.loading') }}
      </p>
      <p v-else-if="!entries.length" class="muted">
        {{ t('fileHistory.empty') }}
      </p>
      <ol class="file-operation-list">
        <li
          v-for="entry in entries"
          :key="entry.id"
          class="file-operation"
          :class="{ selected: selected === entry.id }"
        >
          <button
            class="operation-summary"
            type="button"
            :aria-expanded="selected === entry.id"
            :disabled="restoring"
            @click="
              selected === entry.id
                ? ((selected = ''), (detail = undefined))
                : inspect(entry)
            "
          >
            <span class="operation-version">#{{ entry.revision }}</span>
            <span class="operation-description">
              <strong>{{ t(`fileHistory.actions.${entry.action}`) }}</strong>
              <span class="muted"
                >{{ entry.actorName || entry.actorId.slice(0, 8) }} ·
                {{ formatDateTime(entry.createdAt) }}</span
              >
              <span v-if="entry.reason" class="operation-reason">{{
                entry.reason
              }}</span>
            </span>
            <span class="operation-counts">
              <span>{{
                t('fileHistory.changeCount', { count: entry.changeCount })
              }}</span>
              <span class="muted">{{
                t('fileHistory.fileCount', { count: entry.fileCount })
              }}</span>
            </span>
            <span aria-hidden="true">{{
              selected === entry.id ? '▴' : '▾'
            }}</span>
          </button>
          <div v-if="selected === entry.id" class="operation-detail">
            <p v-if="loadingDetail" role="status">{{ t('common.loading') }}</p>
            <template v-else-if="detail">
              <ul class="file-changes">
                <li
                  v-for="(change, index) in detail.changes"
                  :key="index"
                  :data-change="change.kind"
                >
                  <span class="change-kind">{{
                    t(`fileHistory.kinds.${change.kind}`)
                  }}</span>
                  <span v-if="change.before">{{ change.before.path }}</span>
                  <span v-if="change.before && change.after" aria-hidden="true"
                    >→</span
                  >
                  <span v-if="change.after">{{ change.after.path }}</span>
                </li>
              </ul>
              <details class="file-snapshot">
                <summary>
                  {{
                    t('fileHistory.snapshot', { count: detail.files.length })
                  }}
                </summary>
                <ul>
                  <li v-for="file in detail.files" :key="file.id">
                    <span>{{ file.path }}</span
                    ><span class="muted"
                      >{{ file.size.toLocaleString() }} B</span
                    >
                  </li>
                </ul>
              </details>
              <div class="restore-controls">
                <label
                  >{{ t('fileHistory.restoreReason')
                  }}<input
                    v-model="reason"
                    maxlength="2048"
                    :disabled="restoring"
                /></label>
                <button
                  type="button"
                  class="secondary restore-file-space"
                  :disabled="restoring || loading || !reason.trim()"
                  @click="confirmation?.show()"
                >
                  {{ t('fileHistory.restore') }}
                </button>
              </div>
            </template>
          </div>
        </li>
      </ol>
      <button
        v-if="cursor"
        type="button"
        class="secondary"
        :disabled="loading || restoring"
        @click="load(true)"
      >
        {{ t('fileHistory.more') }}
      </button>
    </dialog>
    <ConfirmDialog
      ref="confirmation"
      :title="t('fileHistory.restore')"
      :message="
        t('fileHistory.confirm', {
          revision: detail?.entry.revision,
          count: detail?.files.length,
        })
      "
      @confirm="restore"
    />
  </Teleport>
</template>

<style scoped>
.files-history-dialog {
  width: min(960px, calc(100vw - 32px));
  max-height: 88dvh;
  overflow: auto;
  padding: 24px;
  border: 1px solid var(--border);
  border-radius: 10px;
  color: var(--text);
  background: var(--surface);
  box-shadow: 0 24px 64px #0005;
}
.files-history-dialog::backdrop {
  background: #0009;
}
.history-heading,
.history-controls {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 16px;
}
.history-heading h2 {
  margin: 0;
  font-size: 1.25rem;
}
.history-heading p {
  margin: 8px 0 20px;
  line-height: 1.6;
  font-size: 0.875rem;
}
.history-heading > button {
  flex: none;
}
.history-controls {
  align-items: center;
  margin-bottom: 12px;
}
.history-error {
  color: light-dark(#b91c1c, #fda4af);
}
.file-operation-list,
.file-changes,
.file-snapshot ul {
  list-style: none;
  padding: 0;
  margin: 0;
}
.file-operation {
  border-top: 1px solid var(--border);
}
.file-operation:last-child {
  border-bottom: 1px solid var(--border);
}
.operation-summary {
  display: flex;
  align-items: center;
  gap: 16px;
  width: 100%;
  padding: 16px 4px;
  border: 0;
  text-align: left;
  cursor: pointer;
  background: transparent;
}
.operation-summary:hover,
.selected > .operation-summary {
  background: color-mix(in srgb, var(--primary) 7%, transparent);
}
.operation-summary:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: -2px;
}
.operation-version {
  color: var(--primary);
  font:
    0.85rem ui-monospace,
    monospace;
}
.operation-description {
  display: grid;
  gap: 5px;
  flex: 1;
  min-width: 0;
}
.operation-description .muted,
.operation-reason {
  font-size: 0.8rem;
  overflow-wrap: anywhere;
}
.operation-counts {
  display: grid;
  gap: 5px;
  font-size: 0.8rem;
  text-align: right;
  flex: none;
}
.operation-detail {
  padding: 0 16px 18px;
}
.file-changes {
  max-height: 260px;
  overflow: auto;
}
.file-changes li {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 6px 12px;
  padding: 6px 0;
  font-size: 0.85rem;
  overflow-wrap: anywhere;
}
.change-kind {
  color: var(--primary);
  flex: none;
}
[data-change='delete'] .change-kind {
  color: light-dark(#b91c1c, #fda4af);
}
[data-change='add'] .change-kind {
  color: light-dark(#15803d, #86efac);
}
.file-snapshot {
  margin-top: 12px;
  font-size: 0.85rem;
}
.file-snapshot summary {
  color: var(--muted);
  cursor: pointer;
}
.file-snapshot ul {
  max-height: 260px;
  overflow: auto;
  margin-top: 8px;
}
.file-snapshot li {
  display: flex;
  justify-content: space-between;
  gap: 16px;
  padding: 4px 0;
  overflow-wrap: anywhere;
}
.restore-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 12px;
  margin-top: 18px;
}
.restore-controls label {
  flex: 1;
  min-width: min(240px, 100%);
  font-size: 0.8rem;
}
.restore-controls input {
  width: 100%;
}
@media (max-width: 480px) {
  .files-history-dialog {
    padding: 16px;
  }
  .operation-summary {
    gap: 8px;
  }
  .operation-counts {
    max-width: 90px;
  }
  .operation-detail {
    padding-inline: 4px;
  }
}
</style>
