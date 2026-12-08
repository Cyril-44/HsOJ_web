<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import VerdictBadge from '../../../shared/components/VerdictBadge.vue'
import { formatScore } from '../../../shared/format/score'
import type { UnifiedBatchLogRow } from '../batch-log-model'

const props = withDefaults(
  defineProps<{
    rows: UnifiedBatchLogRow[]
    loading?: boolean
    hasMore?: boolean
    loadingMore?: boolean
    ariaLabel?: string
  }>(),
  {
    loading: false,
    hasMore: false,
    loadingMore: false,
    ariaLabel: '',
  },
)

const emit = defineEmits<{ loadMore: [] }>()

const { t } = useI18n()
const rowHeight = 42
const logEl = ref<HTMLElement | null>(null)
const scrollTop = ref(0)
const viewportHeight = ref(420)
let stickToBottom = true
let suppressEdgeFetch = false
const flashingKeys = ref<Record<string, true>>({})
let flashTimer = 0

const visibleWindow = computed(() => {
  const start = Math.max(0, Math.floor(scrollTop.value / rowHeight) - 8)
  const end = Math.min(
    props.rows.length,
    Math.ceil((scrollTop.value + viewportHeight.value) / rowHeight) + 12,
  )
  return {
    items: props.rows.slice(start, end),
    before: start * rowHeight,
    after: Math.max(0, (props.rows.length - end) * rowHeight),
  }
})

function formatTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })
}

function scoreTone(score: number, maxScore: number) {
  if (!Number.isFinite(score) || !Number.isFinite(maxScore) || maxScore <= 0)
    return 'neutral'
  if (score >= maxScore) return 'full'
  if (score > 0) return 'partial'
  return 'zero'
}

function progressPercent(completed: number, total: number): number {
  if (!Number.isFinite(total) || total <= 0) return 0
  return Math.min(100, Math.max(0, Math.round((completed / total) * 100)))
}

function onScroll(event: Event) {
  const panel = event.currentTarget as HTMLElement
  scrollTop.value = panel.scrollTop
  viewportHeight.value = panel.clientHeight || 420
  stickToBottom =
    panel.scrollHeight - panel.scrollTop - panel.clientHeight <= 24
  if (suppressEdgeFetch) {
    suppressEdgeFetch = false
    return
  }
  if (
    props.hasMore &&
    !props.loadingMore &&
    panel.scrollHeight - panel.scrollTop - panel.clientHeight <= 160
  ) {
    emit('loadMore')
  }
}

function syncViewport(keepScroll = false) {
  const panel = logEl.value
  if (!panel) return
  viewportHeight.value = panel.clientHeight || 420
  if (!keepScroll && stickToBottom) {
    const target = Math.max(0, panel.scrollHeight - panel.clientHeight)
    if (Math.abs(panel.scrollTop - target) > 1) {
      suppressEdgeFetch = true
      panel.scrollTop = target
      window.requestAnimationFrame(() => {
        suppressEdgeFetch = false
      })
    }
    scrollTop.value = panel.scrollTop
  } else {
    scrollTop.value = panel.scrollTop
  }
}

watch(
  () => props.rows,
  (rows) => {
    const completed = rows
      .filter(
        (row): row is Extract<UnifiedBatchLogRow, { kind: 'result' }> =>
          row.kind === 'result' && Boolean(row.justCompleted),
      )
      .map((row) => row.key)
    if (completed.length > 0) {
      const nextFlash = { ...flashingKeys.value }
      for (const key of completed) nextFlash[key] = true
      flashingKeys.value = nextFlash
      if (flashTimer) window.clearTimeout(flashTimer)
      flashTimer = window.setTimeout(() => {
        flashingKeys.value = {}
      }, 1150)
    }
    void nextTick(() => syncViewport())
  },
)

onBeforeUnmount(() => {
  if (flashTimer) window.clearTimeout(flashTimer)
})

defineExpose({
  syncViewport,
  scrollToTop() {
    const panel = logEl.value
    if (!panel) return
    stickToBottom = false
    panel.scrollTop = 0
    scrollTop.value = 0
  },
})
</script>

<template>
  <div
    ref="logEl"
    class="batch-log"
    role="log"
    tabindex="0"
    :aria-label="ariaLabel || t('contest.batch.completed')"
    aria-live="polite"
    @scroll.passive="onScroll"
  >
    <p v-if="rows.length === 0" class="empty-state">
      {{ loading ? t('contest.batch.loading') : t('contest.batch.noLogs') }}
    </p>
    <div v-else class="batch-log-table" role="table">
      <div class="batch-log-head" role="row">
        <span role="columnheader">{{ t('adminBatch.logColumns.time') }}</span>
        <span role="columnheader">{{ t('adminBatch.logColumns.code') }}</span>
        <span role="columnheader">{{ t('adminBatch.logColumns.problem') }}</span>
        <span role="columnheader">{{ t('adminBatch.logColumns.status') }}</span>
      </div>
      <div
        v-if="visibleWindow.before"
        class="log-spacer"
        :style="{ height: `${visibleWindow.before}px` }"
        aria-hidden="true"
      />
      <div
        v-for="item in visibleWindow.items"
        :key="item.key"
        role="row"
        class="batch-log-row"
        :class="{
          'is-skipped': item.kind === 'skipped',
          'is-active': item.kind === 'active',
          'is-just-completed':
            item.kind === 'result' && Boolean(flashingKeys[item.key]),
        }"
        :data-row-key="item.key"
      >
        <time class="col-time">{{
          formatTime(item.kind === 'active' ? item.timestamp : item.finishedAt)
        }}</time>

        <template v-if="item.kind === 'skipped'">
          <span class="batch-skip-label">{{ t('contest.batch.skipped') }}</span>
          <span class="batch-skip-path mono" :title="item.path">{{
            item.path
          }}</span>
          <span class="batch-skip-reason">{{
            t(`contest.batch.skipReason.${item.reason ?? 'invalid_layout'}`)
          }}</span>
        </template>

        <template v-else-if="item.kind === 'active'">
          <strong class="contestant-name">{{ item.contestant }}</strong>
          <span class="batch-label">{{ item.label }}</span>
          <div class="col-status">
            <RouterLink
              v-if="item.submissionId"
              class="log-status-link"
              :to="`/submissions/${encodeURIComponent(item.submissionId)}`"
            >
              <VerdictBadge
                size="sm"
                status="running"
                :verdict="item.phase === 'compiling' ? 'compiling' : 'running'"
              />
              <div
                class="log-progress-track"
                role="progressbar"
                :aria-valuenow="item.completed"
                aria-valuemin="0"
                :aria-valuemax="Math.max(1, item.total)"
                :aria-label="
                  t('contest.batch.programProgress', {
                    contestant: item.contestant,
                    label: item.label,
                    completed: item.completed,
                    total: item.total,
                  })
                "
              >
                <span
                  class="log-progress-fill"
                  :class="
                    item.phase === 'compiling' ? 'is-compiling' : 'is-running'
                  "
                  :style="{
                    width: `${progressPercent(item.completed, item.total)}%`,
                  }"
                />
              </div>
              <span class="log-progress-count"
                >{{ item.completed }}/{{ item.total }}</span
              >
            </RouterLink>
            <div v-else class="log-status-static">
              <VerdictBadge
                size="sm"
                status="running"
                :verdict="item.phase === 'compiling' ? 'compiling' : 'running'"
              />
              <div
                class="log-progress-track"
                role="progressbar"
                :aria-valuenow="item.completed"
                aria-valuemin="0"
                :aria-valuemax="Math.max(1, item.total)"
                :aria-label="
                  t('contest.batch.programProgress', {
                    contestant: item.contestant,
                    label: item.label,
                    completed: item.completed,
                    total: item.total,
                  })
                "
              >
                <span
                  class="log-progress-fill"
                  :class="
                    item.phase === 'compiling' ? 'is-compiling' : 'is-running'
                  "
                  :style="{
                    width: `${progressPercent(item.completed, item.total)}%`,
                  }"
                />
              </div>
              <span class="log-progress-count"
                >{{ item.completed }}/{{ item.total }}</span
              >
            </div>
          </div>
        </template>

        <template v-else>
          <strong class="contestant-name">{{ item.contestant }}</strong>
          <span class="batch-label">{{ item.label }}</span>
          <div class="col-status">
            <RouterLink
              v-if="item.submissionId"
              class="log-status-link"
              :to="`/submissions/${encodeURIComponent(item.submissionId)}`"
            >
              <VerdictBadge
                size="sm"
                status="done"
                :verdict="item.verdict"
              />
              <strong
                class="batch-score"
                :class="`batch-score--${scoreTone(item.score, item.maxScore)}`"
                >{{ formatScore(item.score)
                }}<small v-if="item.maxScore > 0">
                  / {{ formatScore(item.maxScore) }}</small
                ></strong
              >
            </RouterLink>
            <span v-else class="log-status-static">
              <VerdictBadge
                size="sm"
                status="done"
                :verdict="item.verdict"
              />
              <strong
                class="batch-score"
                :class="`batch-score--${scoreTone(item.score, item.maxScore)}`"
                >{{ formatScore(item.score)
                }}<small v-if="item.maxScore > 0">
                  / {{ formatScore(item.maxScore) }}</small
                ></strong
              >
            </span>
          </div>
        </template>
      </div>
      <div
        v-if="visibleWindow.after"
        class="log-spacer"
        :style="{ height: `${visibleWindow.after}px` }"
        aria-hidden="true"
      />
    </div>
  </div>
</template>

<style scoped>
.empty-state {
  margin: 0;
  padding: 20px 12px;
  text-align: center;
  color: var(--muted);
  font-size: 0.9rem;
}

.batch-log {
  max-height: min(56vh, 540px);
  min-height: 180px;
  overflow: auto;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--surface);
  overscroll-behavior: contain;
}

.batch-log-table {
  min-width: 600px;
}

.batch-log-head,
.batch-log-row {
  display: grid;
  grid-template-columns: 84px minmax(110px, 160px) minmax(120px, 200px) minmax(
      230px,
      1fr
    );
  align-items: center;
  gap: 12px;
  box-sizing: border-box;
  padding: 6px 12px;
  border-bottom: 1px solid var(--border);
  font-size: 0.85rem;
}

.batch-log-head {
  position: sticky;
  top: 0;
  z-index: 1;
  background: var(--surface-muted);
  color: var(--muted);
  font-weight: 600;
  font-size: 0.8rem;
}

.batch-log-row {
  height: 42px;
  min-height: 42px;
  overflow: hidden;
  transition: background-color 0.35s ease;
}

.batch-log-row:last-child {
  border-bottom: 0;
}

.batch-log-row.is-skipped {
  background: color-mix(in srgb, var(--muted) 4%, var(--surface));
}

.batch-log-row.is-just-completed {
  animation: log-complete-flash 1.1s ease;
}

.log-spacer {
  width: 1px;
  pointer-events: none;
}

.col-time,
.batch-score,
.log-progress-count {
  font-variant-numeric: tabular-nums;
}

.col-time {
  color: var(--muted);
  white-space: nowrap;
  font-size: 0.78rem;
}

.contestant-name,
.batch-skip-label,
.batch-skip-path,
.batch-skip-reason,
.batch-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.batch-skip-label {
  color: var(--muted);
}

.batch-skip-path {
  font-size: 0.79rem;
}

.batch-skip-reason {
  color: var(--danger, #dc2626);
  font-size: 0.82rem;
}

.batch-label {
  display: inline-block;
  width: fit-content;
  max-width: 100%;
  padding: 1px 7px;
  border-radius: 4px;
  background: var(--surface-muted);
  font-weight: 600;
}

.col-status {
  min-width: 0;
  display: flex;
  align-items: center;
}

.log-status-link,
.log-status-static {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  max-width: 100%;
  padding: 2px 4px;
  margin: -2px -4px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: inherit;
  text-decoration: none;
  white-space: nowrap;
}

.log-status-link {
  cursor: pointer;
  transition: background-color 0.15s ease;
}

.log-status-link:hover {
  background: color-mix(in srgb, var(--primary) 10%, transparent);
}

.log-progress-track {
  width: 110px;
  height: 6px;
  border-radius: 999px;
  overflow: hidden;
  background: color-mix(in srgb, var(--muted) 22%, transparent);
  flex: none;
}

.log-progress-fill {
  display: block;
  height: 100%;
  border-radius: inherit;
  transition: width 0.25s ease;
}

.log-progress-fill.is-compiling {
  background: light-dark(#d97706, #fbbf24);
}

.log-progress-fill.is-running {
  background: light-dark(#0284c7, #38bdf8);
}

.log-progress-count {
  color: var(--muted);
  font-size: 0.8rem;
}

.batch-score small {
  color: var(--muted);
  font-weight: 500;
}

.batch-score--full {
  color: #2f9e6e;
}

.batch-score--partial {
  color: #b8860b;
}

.batch-score--zero {
  color: var(--danger, #dc2626);
}

@keyframes log-complete-flash {
  0% {
    background-color: color-mix(in srgb, #2f9e6e 18%, transparent);
  }
  100% {
    background-color: transparent;
  }
}

@media (prefers-reduced-motion: reduce) {
  .batch-log-row.is-just-completed {
    animation: none;
  }
}

@media (max-width: 600px) {
  .batch-log-table {
    min-width: 0;
  }
  .batch-log-head,
  .batch-log-row {
    grid-template-columns: 54px minmax(48px, 0.75fr) minmax(48px, 0.8fr) minmax(
        96px,
        1.45fr
      );
    gap: 6px;
    padding-inline: 8px;
    font-size: 0.74rem;
  }
  .col-time {
    overflow: hidden;
    text-overflow: ellipsis;
    font-size: 0.7rem;
  }
  .col-status {
    overflow: hidden;
  }
  .log-status-link,
  .log-status-static {
    gap: 6px;
  }
  .log-progress-track {
    width: 40px;
  }
  .batch-score,
  .log-progress-count {
    font-size: 0.7rem;
  }
}
</style>
