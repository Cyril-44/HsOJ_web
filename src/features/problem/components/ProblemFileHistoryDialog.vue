<script setup lang="ts">
import { ref, watch, nextTick } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  createProblemFilesApi,
  type ProblemFileEntry,
  type ProblemFileChange,
} from '../problem-files-api'
import { useProblemEditorSession } from '../editor-session'
import type { ProblemRevision } from '../types'
import HistoryRestoreAction from './HistoryRestoreAction.vue'
import { getApiErrorMessage } from '../../../shared/api/http'
const props = defineProps<{ open: boolean; slug: string }>()
const emit = defineEmits<{ close: []; restored: [] }>()
const { t } = useI18n()
const api = createProblemFilesApi(useProblemEditorSession())
const dialog = ref<HTMLDialogElement>()
const entries = ref<(ProblemRevision & { fileCount: number })[]>([])
const files = ref<ProblemFileEntry[]>([]),
  changes = ref<ProblemFileChange[]>([])
const selected = ref<ProblemRevision>()
const loading = ref(false),
  restoring = ref(false),
  error = ref('')
const page = ref(1),
  total = ref(0)
let requestId = 0,
  detailId = 0
async function inspect(entry: ProblemRevision) {
  const run = ++detailId
  selected.value = entry
  try {
    const result = await api.historyFiles(props.slug, entry.id)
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
    if (entries.value[0]) await inspect(entries.value[0])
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
async function restore(reason: string) {
  if (!selected.value) return
  restoring.value = true
  try {
    await api.restore(props.slug, selected.value.id, reason)
    emit('restored')
    emit('close')
  } catch (cause) {
    error.value = getApiErrorMessage(cause)
  } finally {
    restoring.value = false
  }
}
function turn(delta: number) {
  page.value += delta
  void load()
}
watch(
  [() => props.open, () => props.slug],
  async ([open]) => {
    if (open) {
      page.value = 1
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
      <button type="button" @click="emit('close')">
        {{ t('common.close') }}
      </button>
    </header>
    <p v-if="error" role="alert">
      {{ error }}
      <button type="button" @click="load">{{ t('common.retry') }}</button>
    </p>
    <p v-if="loading" role="status">{{ t('common.loading') }}</p>
    <div class="history-layout">
      <nav aria-label="文件操作历史">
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
          ><span
            >{{ t('fileHistory.fileCount', { count: entry.fileCount }) }} ·
            {{ entry.reason }}</span
          ><small>{{ new Date(entry.createdAt).toLocaleString() }}</small>
        </button>
        <div class="pages">
          <button
            type="button"
            :disabled="page <= 1 || loading"
            @click="turn(-1)"
          >
            ←</button
          ><span>{{ page }} / {{ Math.max(1, Math.ceil(total / 20)) }}</span
          ><button
            type="button"
            :disabled="page * 20 >= total || loading"
            @click="turn(1)"
          >
            →
          </button>
        </div>
      </nav>
      <section v-if="selected">
        <h3>#{{ selected.revisionNo }}</h3>
        <ul class="file-changes">
          <li v-for="(change, index) in changes" :key="index">
            {{ t(`fileHistory.kinds.${change.kind}`) }} ·
            {{ change.before?.path
            }}<span v-if="change.before && change.after"> → </span
            >{{ change.after?.path }}
          </li>
        </ul>
        <ul class="file-list">
          <li v-for="file in files" :key="file.path">
            <span>{{ file.path }}</span
            ><small>{{ file.size }} B</small>
          </li>
        </ul>
        <HistoryRestoreAction
          :key="`${slug}:${selected.id}`"
          :revision="selected.revisionNo"
          scope="files"
          :disabled="restoring"
          :auto-reason="`恢复修订 #${selected.revisionNo} 的文件清单`"
          @run="restore"
        />
      </section>
    </div>
  </dialog>
</template>
<style scoped>
.file-history-dialog {
  width: min(1000px, 95vw);
  max-height: 90dvh;
  overflow: auto;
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
header,
.pages {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
.history-layout {
  display: grid;
  grid-template-columns: minmax(190px, 30%) minmax(0, 1fr);
  gap: 20px;
}
nav > button {
  display: grid;
  text-align: left;
  gap: 4px;
  width: 100%;
  border: 0;
  background: transparent;
  padding: 10px;
}
nav > button.active {
  background: var(--primary-soft);
  color: var(--primary);
}
.file-list,
.file-changes {
  padding: 0;
  list-style: none;
  max-height: 45vh;
  overflow: auto;
}
.file-list li {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 4px 0;
  border-bottom: 1px solid var(--border);
}
@media (max-width: 700px) {
  .history-layout {
    grid-template-columns: 1fr;
  }
}
</style>
