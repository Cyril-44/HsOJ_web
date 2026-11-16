<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { uploadQueue } from './upload-jobs'
const collapsed = ref(false)
const { t } = useI18n()
const jobs = uploadQueue.items
const visibleJobs = computed(() =>
  collapsed.value
    ? jobs.value.filter((job) => job.status === 'conflict')
    : jobs.value,
)
const renameJobId = ref<string | null>(null)
const existingName = ref('')
const incomingName = ref('')
const renameConflictKey = ref('')
const renameDialog = ref<HTMLDialogElement | null>(null)
const renameTarget = computed(() => {
  const job = jobs.value.find((item) => item.id === renameJobId.value)
  return {
    status: job?.status,
    conflict: job?.status === 'conflict' ? job.conflict : undefined,
  }
})
const validName = (name: string) =>
  name.length > 0 &&
  name.trim().length > 0 &&
  name !== '.' &&
  name !== '..' &&
  !/[\\/\u0000-\u001f]/.test(name) &&
  new TextEncoder().encode(name).length <= 255
const renameValid = computed(
  () =>
    validName(existingName.value) &&
    validName(incomingName.value) &&
    existingName.value !== incomingName.value,
)
watch(renameTarget, (target) => {
  const conflict = target.conflict
  if (conflict) {
    const key = `${conflict.index}:${conflict.existing.id}:${conflict.existing.path}:${conflict.incoming.path}`
    if (renameConflictKey.value && renameConflictKey.value !== key) {
      existingName.value = conflict.existing.name
      incomingName.value = conflict.incoming.name
      renameConflictKey.value = key
    }
    return
  }
  if (
    !target.status ||
    target.status === 'completed' ||
    target.status === 'error'
  ) {
    renameJobId.value = null
    existingName.value = ''
    incomingName.value = ''
    renameConflictKey.value = ''
    renameDialog.value?.close()
  }
})
function openRename(
  jobId: string,
  conflict: NonNullable<(typeof jobs.value)[number]['conflict']>,
) {
  if (renameJobId.value !== jobId) {
    renameJobId.value = jobId
    existingName.value = conflict.existing.name
    incomingName.value = conflict.incoming.name
    renameConflictKey.value = `${conflict.index}:${conflict.existing.id}:${conflict.existing.path}:${conflict.incoming.path}`
  }
  void nextTick(() => {
    const dialog = renameDialog.value
    if (dialog && !dialog.open) dialog.showModal()
  })
}
function cancelRename() {
  renameDialog.value?.close()
}
async function resolve(
  jobId: string,
  action: 'replace' | 'discard' | 'rename',
) {
  await uploadQueue.resolve(jobId, {
    action,
    ...(action === 'rename'
      ? { existingName: existingName.value, incomingName: incomingName.value }
      : {}),
  })
}
const terminal = (status: string) =>
  status === 'completed' || status === 'error'
function formatBytes(value: number) {
  if (value < 1024) return `${Math.round(value)} B`
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KiB`
  return `${(value / (1024 * 1024)).toFixed(1)} MiB`
}
</script>
<template>
  <aside
    v-if="jobs.length"
    class="upload-queue"
    :aria-label="t('uploadQueue.title')"
  >
    <button
      class="queue-heading"
      type="button"
      :aria-expanded="!collapsed"
      @click="collapsed = !collapsed"
    >
      <span>{{ t('uploadQueue.title') }} ({{ jobs.length }})</span>
      <span aria-hidden="true">{{ collapsed ? '+' : '−' }}</span>
    </button>
    <ul v-if="visibleJobs.length">
      <li
        v-for="job in visibleJobs"
        :key="job.id"
      >
        <strong
          class="queue-label"
          :title="job.label"
        >{{ job.label }}</strong>
        <button
          v-if="terminal(job.status)"
          class="queue-dismiss"
          type="button"
          :aria-label="t('uploadQueue.dismissed')"
          @click="uploadQueue.dismiss(job.id)"
        >
          ×
        </button>
        <span
          class="queue-state"
          aria-live="polite"
        >{{
          job.status === 'waiting'
            ? t('uploadQueue.waiting')
            : job.status === 'conflict'
              ? job.error || ''
              : job.status === 'error'
                ? job.error
                : job.status === 'completed'
                  ? t('uploadQueue.completed')
                  : t(`uploadQueue.${job.phase}`)
        }}</span>
        <template v-if="job.status === 'conflict' && job.conflict">
          <div class="queue-conflict">
            <p>{{ t('uploadQueue.conflictMessage') }}</p>
            <p class="conflict-file">
              <span>{{ t('uploadQueue.existingFile') }}</span><strong>{{ job.conflict.existing.path }} ·
                {{
                  job.conflict.existing.kind === 'directory'
                    ? t('uploadQueue.folder')
                    : formatBytes(job.conflict.existing.size)
                }}</strong>
            </p>
            <p class="conflict-file">
              <span>{{ t('uploadQueue.incomingFile') }}</span><strong>{{ job.conflict.incoming.path }} ·
                {{ formatBytes(job.conflict.incoming.size) }}</strong>
            </p>
            <div class="conflict-actions">
              <button
                type="button"
                :disabled="!job.conflict.canReplace"
                @click="resolve(job.id, 'replace')"
              >
                {{ t('uploadQueue.replace') }}
              </button>
              <button
                type="button"
                @click="openRename(job.id, job.conflict)"
              >
                {{ t('uploadQueue.rename') }}
              </button>
              <button
                type="button"
                @click="resolve(job.id, 'discard')"
              >
                {{ t('uploadQueue.discard') }}
              </button>
            </div>
          </div>
        </template>
        <details
          v-if="job.fileNames && job.fileNames.length > 1"
          class="queue-files"
        >
          <summary>
            {{ t('uploadQueue.fileList', { count: job.fileNames.length }) }}
          </summary>
          <ul>
            <li
              v-for="(name, index) in job.fileNames"
              :key="`${job.id}:${index}`"
              :title="name"
            >
              {{ name }}
            </li>
          </ul>
        </details>
        <small
          v-if="job.fileIndex && job.fileCount"
          class="queue-progress-text"
        >
          {{
            t('uploadQueue.filePosition', {
              index: job.fileIndex,
              count: job.fileCount,
            })
          }}
        </small>
        <small
          v-else-if="job.batchIndex && job.batchCount"
          class="queue-progress-text"
        >
          {{
            t('uploadQueue.batchPosition', {
              index: job.batchIndex,
              count: job.batchCount,
            })
          }}
        </small>
        <small
          v-if="job.percent !== undefined"
          class="queue-progress-text"
        >
          {{ Math.round(job.percent) }}%
        </small>
        <small
          v-if="job.bytes !== undefined"
          class="queue-progress-text"
        >
          {{
            job.totalBytes !== undefined
              ? t('uploadQueue.received', {
                bytes: formatBytes(job.bytes),
                total: formatBytes(job.totalBytes),
              })
              : t('uploadQueue.receivedUnknown', {
                bytes: formatBytes(job.bytes),
              })
          }}
        </small>
        <progress
          v-if="job.status === 'running' && job.percent !== undefined"
          :value="job.percent"
          max="100"
          :aria-label="t('uploadQueue.progress', { label: job.label })"
        />
        <progress
          v-else-if="job.status === 'running'"
          :aria-label="t('uploadQueue.progress', { label: job.label })"
        />
      </li>
    </ul>
    <dialog
      ref="renameDialog"
      class="queue-rename-dialog"
      :aria-labelledby="'queue-rename-title'"
      @cancel.prevent="cancelRename"
    >
      <form @submit.prevent="resolve(renameJobId!, 'rename')">
        <h2 id="queue-rename-title">
          {{ t('uploadQueue.renameTitle') }}
        </h2>
        <p>{{ t('uploadQueue.renameHint') }}</p>
        <label>{{ t('uploadQueue.existingFile') }}
          <input
            v-model="existingName"
            :aria-label="t('uploadQueue.existingFile')"
            maxlength="255"
            autocomplete="off"
          >
        </label>
        <label>{{ t('uploadQueue.incomingFile') }}
          <input
            v-model="incomingName"
            :aria-label="t('uploadQueue.incomingFile')"
            maxlength="255"
            autocomplete="off"
          >
        </label>
        <p
          v-if="!renameValid"
          class="rename-error"
          role="alert"
        >
          {{ t('uploadQueue.invalidNames') }}
        </p>
        <div class="dialog-actions">
          <button
            type="button"
            @click="cancelRename"
          >
            {{ t('uploadQueue.cancel') }}
          </button>
          <button
            type="submit"
            :disabled="!renameValid"
          >
            {{ t('uploadQueue.applyRename') }}
          </button>
        </div>
      </form>
    </dialog>
  </aside>
</template>
<style scoped>
.upload-queue {
  position: fixed;
  right: 1rem;
  bottom: 1rem;
  z-index: 900;
  width: min(23rem, calc(100vw - 2rem));
  max-height: 50vh;
  overflow: auto;
  background: var(--surface-raised);
  color: var(--text);
  border: 1px solid var(--border);
  border-radius: 0.5rem;
  padding: 0.75rem;
  box-shadow: 0 4px 18px #0003;
}
.queue-heading {
  display: flex;
  justify-content: space-between;
  align-items: center;
  width: 100%;
  text-align: left;
  font-size: 0.85rem;
  font-weight: 600;
  border: 0;
  padding: 0.15rem;
  color: inherit;
  background: transparent;
  cursor: pointer;
}
.upload-queue ul {
  list-style: none;
  padding: 0;
  margin: 0.5rem 0 0;
}
.upload-queue li {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 0.2rem 0.4rem;
  padding: 0.35rem 0;
  border-top: 1px solid var(--border);
}
.queue-label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 0.8rem;
}
.queue-state {
  grid-column: 1 / -1;
  min-width: 0;
  overflow-wrap: anywhere;
  font-size: 0.75rem;
}
.queue-progress-text {
  grid-column: 1 / -1;
  font-size: 0.7rem;
  overflow-wrap: anywhere;
}
.upload-queue progress {
  grid-column: 1/-1;
  width: 100%;
}
.queue-dismiss {
  grid-column: 2;
  grid-row: 1;
  justify-self: end;
  border: 0;
  padding: 0 0.2rem;
  color: var(--muted);
  background: transparent;
  cursor: pointer;
}
.queue-conflict {
  grid-column: 1 / -1;
  min-width: 0;
  padding: 0.35rem;
  border-radius: 0.35rem;
  background: color-mix(in srgb, var(--surface) 80%, var(--text) 5%);
}
.queue-conflict p {
  margin: 0.15rem 0;
  font-size: 0.72rem;
}
.conflict-file {
  display: flex;
  justify-content: space-between;
  gap: 0.5rem;
}
.conflict-file strong {
  overflow-wrap: anywhere;
  text-align: right;
}
.conflict-actions,
.dialog-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.35rem;
  margin-top: 0.45rem;
}
.conflict-actions button,
.queue-rename-dialog button {
  min-height: 2rem;
}
.conflict-actions button,
.dialog-actions button {
  padding: 0.35rem 0.6rem;
  color: var(--text);
  background: var(--surface-raised);
  border: 1px solid var(--border);
  border-radius: var(--button-radius);
  font: inherit;
  font-size: 0.75rem;
  font-weight: 600;
  cursor: pointer;
  transition:
    background-color 0.15s ease,
    border-color 0.15s ease,
    color 0.15s ease;
}
.conflict-actions button:hover:not(:disabled),
.dialog-actions button:hover:not(:disabled) {
  color: var(--primary);
  background: var(--primary-soft);
  border-color: var(--primary);
}
.conflict-actions button:focus-visible,
.dialog-actions button:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: 2px;
}
.conflict-actions button:disabled,
.dialog-actions button:disabled {
  color: var(--muted);
  background: var(--surface-muted);
  border-color: var(--border);
  cursor: not-allowed;
}
.queue-rename-dialog {
  width: min(25rem, calc(100vw - 2rem));
  max-height: min(90vh, 38rem);
  padding: 1rem;
  color: var(--text);
  background: var(--surface-raised);
  border: 1px solid var(--border);
  border-radius: 0.6rem;
  box-shadow: 0 8px 32px #0005;
}
.queue-rename-dialog::backdrop {
  background: #0008;
}
.queue-rename-dialog h2 {
  margin: 0 0 0.4rem;
  font-size: 1rem;
}
.queue-rename-dialog p {
  font-size: 0.8rem;
}
.queue-rename-dialog label {
  display: grid;
  gap: 0.25rem;
  margin: 0.7rem 0;
  font-size: 0.8rem;
}
.queue-rename-dialog input {
  width: 100%;
  min-width: 0;
  box-sizing: border-box;
  padding: 0.5rem;
  color: var(--text);
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 0.3rem;
}
.rename-error {
  color: var(--danger, #b42318);
}
.queue-rename-dialog button:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}
.queue-files {
  grid-column: 1 / -1;
  min-width: 0;
  color: var(--muted);
  font-size: 0.7rem;
}
.queue-files summary {
  cursor: pointer;
}
.queue-files ul {
  margin-top: 0.2rem;
}
.queue-files li {
  display: block;
  padding: 0.15rem 0;
  border: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 0.7rem;
}
</style>
