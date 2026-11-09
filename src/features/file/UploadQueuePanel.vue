<script setup lang="ts">
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { uploadQueue } from './upload-jobs'
const collapsed = ref(false)
const { t } = useI18n()
const jobs = uploadQueue.items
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
    <ul v-if="!collapsed">
      <li v-for="job in jobs" :key="job.id">
        <strong class="queue-label" :title="job.label">{{ job.label }}</strong>
        <button
          v-if="terminal(job.status)"
          class="queue-dismiss"
          type="button"
          :aria-label="t('uploadQueue.dismissed')"
          @click="uploadQueue.dismiss(job.id)"
        >
          ×
        </button>
        <span class="queue-state" aria-live="polite">{{
          job.status === 'waiting'
            ? t('uploadQueue.waiting')
            : job.status === 'error'
              ? job.error
              : job.status === 'completed'
                ? t('uploadQueue.completed')
                : t(`uploadQueue.${job.phase}`)
        }}</span>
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
        <small v-if="job.percent !== undefined" class="queue-progress-text">
          {{ Math.round(job.percent) }}%
        </small>
        <small v-if="job.bytes !== undefined" class="queue-progress-text">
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
          v-if="
            job.status === 'running' &&
            job.percent !== undefined &&
            job.percent < 100
          "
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
