<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  downloadQueue,
  formatDownloadBytes,
  formatDownloadSpeed,
  type DownloadJobState,
} from './download-jobs'

const { t } = useI18n()
const collapsed = ref(false)
const items = computed(() => downloadQueue.items.value)
const activeCount = computed(() => downloadQueue.activeCount.value)
const finishedCount = computed(() => downloadQueue.finishedCount.value)

function isActive(item: DownloadJobState) {
  return item.status === 'waiting' || item.status === 'downloading'
}

function statusText(item: DownloadJobState) {
  if (item.status === 'completed') return t('downloadQueue.completed')
  if (item.status === 'cancelled') return t('downloadQueue.cancelled')
  if (item.status === 'error') return item.error || t('errors.requestFailed')
  if (item.status === 'waiting') return t('downloadQueue.waiting')
  return item.percent !== undefined
    ? `${t('downloadQueue.downloading')} (${item.percent}%)`
    : t('downloadQueue.downloading')
}

function detailText(item: DownloadJobState) {
  const parts: string[] = []
  if (item.totalBytes !== undefined && item.totalBytes > 0) {
    parts.push(
      t('downloadQueue.received', {
        bytes: formatDownloadBytes(item.loadedBytes),
        total: formatDownloadBytes(item.totalBytes),
      }),
    )
  } else if (item.loadedBytes > 0) {
    parts.push(
      t('downloadQueue.receivedUnknown', {
        bytes: formatDownloadBytes(item.loadedBytes),
      }),
    )
  }
  if (
    item.status === 'downloading' &&
    item.bytesPerSecond !== undefined &&
    item.bytesPerSecond > 0
  ) {
    parts.push(formatDownloadSpeed(item.bytesPerSecond))
  }
  return parts.join(' · ')
}
</script>

<template>
  <aside
    v-if="items.length"
    class="download-queue"
    role="region"
    :aria-label="t('downloadQueue.title')"
  >
    <div class="queue-header">
      <button
        type="button"
        class="queue-heading"
        :aria-expanded="!collapsed"
        @click="collapsed = !collapsed"
      >
        <span>
          {{ t('downloadQueue.title') }} ({{
            activeCount ? `${activeCount}/${items.length}` : items.length
          }})
        </span>
        <span aria-hidden="true">{{ collapsed ? '+' : '−' }}</span>
      </button>
      <button
        v-if="finishedCount > 0"
        type="button"
        class="queue-clear"
        @click="downloadQueue.clearFinished()"
      >
        {{ t('downloadQueue.clearFinished') }}
      </button>
    </div>
    <ul v-if="!collapsed">
      <li
        v-for="item in items"
        :key="item.id"
        :data-status="item.status"
      >
        <span class="queue-label" :title="item.filename">
          {{ item.filename }}
        </span>
        <button
          v-if="isActive(item)"
          type="button"
          class="queue-action"
          :aria-label="t('downloadQueue.cancelNamed', { label: item.filename })"
          @click="downloadQueue.cancel(item.id)"
        >
          {{ t('common.cancel') }}
        </button>
        <button
          v-else
          type="button"
          class="queue-dismiss"
          :aria-label="t('downloadQueue.dismiss')"
          @click="downloadQueue.dismiss(item.id)"
        >
          ×
        </button>
        <span
          class="queue-state"
          :class="{
            'queue-state--error': item.status === 'error',
            'queue-state--completed': item.status === 'completed',
          }"
        >
          {{ statusText(item) }}
        </span>
        <span v-if="detailText(item)" class="queue-progress-text muted">
          {{ detailText(item) }}
        </span>
        <progress
          v-if="isActive(item) || item.status === 'completed'"
          :value="
            item.status === 'completed'
              ? 100
              : item.percent !== undefined
                ? item.percent
                : undefined
          "
          max="100"
          :aria-label="t('downloadQueue.progress', { label: item.filename })"
        />
      </li>
    </ul>
  </aside>
</template>

<style scoped>
.download-queue {
  position: relative;
  width: min(23rem, calc(100vw - 2rem));
  max-height: 40vh;
  overflow: auto;
  pointer-events: auto;
  background: var(--surface-raised);
  color: var(--text);
  border: 1px solid var(--border);
  border-radius: 0.5rem;
  padding: 0.75rem;
  box-shadow: 0 4px 18px #0003;
}
.queue-header {
  display: flex;
  align-items: center;
  gap: 0.45rem;
}
.queue-heading {
  display: flex;
  flex: 1;
  min-width: 0;
  justify-content: space-between;
  align-items: center;
  text-align: left;
  font-size: 0.85rem;
  font-weight: 600;
  border: 0;
  padding: 0.15rem;
  color: inherit;
  background: transparent;
  cursor: pointer;
}
.queue-clear {
  flex: none;
  border: 0;
  padding: 0.15rem 0.35rem;
  border-radius: var(--button-radius);
  font-size: 0.72rem;
  color: var(--muted);
  background: transparent;
  cursor: pointer;
}
.queue-clear:hover {
  color: var(--primary);
  background: var(--primary-soft);
}
.download-queue ul {
  list-style: none;
  padding: 0;
  margin: 0.5rem 0 0;
}
.download-queue li {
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
  font-weight: 500;
}
.queue-state {
  grid-column: 1 / -1;
  min-width: 0;
  overflow-wrap: anywhere;
  font-size: 0.75rem;
}
.queue-state--error {
  color: #dc2626;
}
.queue-state--completed {
  color: #16a34a;
}
:root[data-theme='dark'] .queue-state--error {
  color: #fca5a5;
}
:root[data-theme='dark'] .queue-state--completed {
  color: #86efac;
}
.queue-progress-text {
  grid-column: 1 / -1;
  font-size: 0.7rem;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.download-queue progress {
  grid-column: 1 / -1;
  width: 100%;
  height: 6px;
  accent-color: var(--primary);
}
.queue-action {
  grid-column: 2;
  grid-row: 1;
  justify-self: end;
  border: 1px solid var(--border);
  border-radius: var(--button-radius);
  padding: 0.1rem 0.4rem;
  font-size: 0.7rem;
  color: var(--muted);
  background: transparent;
  cursor: pointer;
}
.queue-action:hover {
  color: var(--primary);
  border-color: var(--primary);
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
.queue-dismiss:hover {
  color: var(--text);
}
</style>
