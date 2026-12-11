<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { useI18n } from 'vue-i18n'
import VerdictBadge from '../../../shared/components/VerdictBadge.vue'
import { formatScore } from '../../../shared/format/score'
import type { ContestBatch, ContestBatchLog } from '../types'

const props = defineProps<{
  logs: ContestBatchLog[]
  activePrograms: ContestBatch['activePrograms']
  loading: boolean
  label: string
}>()
const { t, locale } = useI18n()
// Rows that arrive after the first rendered page animate in at the top.
const seen = new Set<number>()
let primed = false
let sawLoading = false
const fresh = ref(new Set<number>())
const timers = new Set<number>()
watch(
  () => [props.logs, props.loading] as const,
  ([logs, loading]) => {
    if (loading) sawLoading = true
    if (!primed) {
      if (!logs.length && (loading || !sawLoading)) return
      primed = true
      for (const item of logs) seen.add(item.cursor)
      return
    }
    const arrived = logs.filter((item) => !seen.has(item.cursor))
    for (const item of logs) seen.add(item.cursor)
    if (!arrived.length) return
    const next = new Set(fresh.value)
    for (const item of arrived) next.add(item.cursor)
    fresh.value = next
    const timer = window.setTimeout(() => {
      timers.delete(timer)
      const rest = new Set(fresh.value)
      for (const item of arrived) rest.delete(item.cursor)
      fresh.value = rest
    }, 1800)
    timers.add(timer)
  },
  { immediate: true },
)
onUnmounted(() => {
  for (const timer of timers) window.clearTimeout(timer)
})
const clock = computed(
  () =>
    new Intl.DateTimeFormat(locale.value, {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }),
)
function scoreTone(score: number, max: number) {
  if (max <= 0) return 'neutral'
  return score >= max ? 'full' : score > 0 ? 'partial' : 'zero'
}
</script>

<template>
  <Transition name="batch-live-panel">
    <details v-if="activePrograms.length" class="batch-live" open>
      <summary>
        {{ t('contest.batch.status.running') }} ({{ activePrograms.length }})
      </summary>
      <TransitionGroup tag="div" name="batch-live-item" class="batch-live-list">
        <div
          v-for="item in activePrograms"
          :key="JSON.stringify([item.contestant, item.label])"
          class="is-active"
        >
          <strong class="contestant-name">{{ item.contestant }}</strong>
          <span class="batch-label">{{ item.label }}</span>
          <component
            :is="item.submissionId ? RouterLink : 'span'"
            :to="
              item.submissionId
                ? '/submissions/' + encodeURIComponent(item.submissionId)
                : undefined
            "
            :class="item.submissionId ? 'log-status-link' : 'log-status-static'"
          >
            <VerdictBadge
              size="sm"
              status="running"
              :verdict="item.phase === 'compiling' ? 'compiling' : 'running'"
            />
            <span
              class="log-progress-track"
              role="progressbar"
              :aria-valuenow="item.completed"
              aria-valuemin="0"
              :aria-valuemax="Math.max(1, item.total)"
              :aria-label="t('contest.batch.programProgress', item)"
            >
              <span
                class="log-progress-fill"
                :class="
                  item.phase === 'compiling' ? 'is-compiling' : 'is-running'
                "
                :style="{
                  width:
                    (item.total
                      ? Math.min(100, (100 * item.completed) / item.total)
                      : 0) + '%',
                }"
              ></span>
            </span>
            <span class="log-progress-count"
              >{{ item.completed }}/{{ item.total }}</span
            >
          </component>
        </div>
      </TransitionGroup>
    </details>
  </Transition>
  <div
    class="batch-log"
    role="log"
    tabindex="0"
    :aria-label="label"
    aria-live="polite"
    aria-relevant="additions"
  >
    <p v-if="!logs.length" class="empty-state">
      {{ t(loading ? 'contest.batch.loading' : 'contest.batch.noLogs') }}
    </p>
    <div v-else class="batch-log-table" role="table">
      <div class="batch-log-head" role="row">
        <span role="columnheader">{{ t('adminBatch.logColumns.time') }}</span>
        <span role="columnheader">{{ t('adminBatch.logColumns.code') }}</span>
        <span role="columnheader">{{
          t('adminBatch.logColumns.problem')
        }}</span>
        <span role="columnheader">{{ t('adminBatch.logColumns.status') }}</span>
      </div>
      <div
        v-for="item in logs"
        :key="item.cursor"
        :data-cursor="item.cursor"
        class="batch-log-row"
        role="row"
        :class="{
          'is-skipped': item.kind === 'skipped',
          'is-fresh': fresh.has(item.cursor),
        }"
      >
        <time role="cell" class="col-time" :datetime="item.finishedAt">{{
          clock.format(new Date(item.finishedAt))
        }}</time>
        <template v-if="item.kind === 'skipped'">
          <span role="cell" class="batch-skip-label">{{
            t('contest.batch.skipped')
          }}</span>
          <span role="cell" class="batch-skip-path mono" :title="item.path">{{
            item.path
          }}</span>
          <span role="cell" class="batch-skip-reason">{{
            t(`contest.batch.skipReason.${item.reason}`)
          }}</span>
        </template>
        <template v-else>
          <strong role="cell" class="contestant-name">{{
            item.contestant
          }}</strong>
          <span role="cell" class="batch-label">{{ item.label }}</span>
          <span role="cell" class="col-status">
            <component
              :is="item.submissionId ? RouterLink : 'span'"
              :to="
                item.submissionId
                  ? '/submissions/' + encodeURIComponent(item.submissionId)
                  : undefined
              "
              :class="
                item.submissionId ? 'log-status-link' : 'log-status-static'
              "
            >
              <VerdictBadge size="sm" status="done" :verdict="item.verdict" />
              <strong
                class="batch-score"
                :class="`batch-score--${scoreTone(item.score, item.maxScore)}`"
                >{{ formatScore(item.score)
                }}<small v-if="item.maxScore > 0">
                  / {{ formatScore(item.maxScore) }}</small
                ></strong
              >
            </component>
          </span>
        </template>
      </div>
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
  overflow-anchor: none;
}

.batch-live {
  margin: 0.15rem 0 0.45rem;
}
.batch-live summary {
  width: fit-content;
  cursor: pointer;
  color: var(--muted);
  font-size: 0.82rem;
}
.batch-live-list {
  display: flex;
  flex-wrap: wrap;
  gap: 0.25rem 0.65rem;
  max-height: 7.5rem;
  overflow: auto;
  padding: 0.35rem 0.25rem;
}
.batch-live-list .is-active {
  display: flex;
  align-items: center;
  gap: 0.35rem;
  min-width: 0;
  max-width: 100%;
}
.batch-live-list .contestant-name {
  max-width: 13em;
}
.batch-log-table {
  min-width: 0;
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

.batch-log-row.is-fresh {
  animation:
    batch-log-arrive 0.55s cubic-bezier(0.22, 1, 0.36, 1) both,
    batch-log-flash 1.6s ease-out;
}

@keyframes batch-log-arrive {
  from {
    max-height: 0;
    min-height: 0;
    padding-block: 0;
    border-bottom-color: transparent;
    opacity: 0;
    transform: translateY(-10px);
  }
  to {
    max-height: var(--log-row-max, 42px);
  }
}

@keyframes batch-log-flash {
  from {
    background-color: color-mix(in srgb, var(--primary) 18%, var(--surface));
  }
}

.batch-live-item-move,
.batch-live-item-enter-active,
.batch-live-item-leave-active {
  transition:
    opacity 0.28s ease,
    transform 0.32s cubic-bezier(0.22, 1, 0.36, 1);
}

.batch-live-item-enter-from {
  opacity: 0;
  transform: translateY(-4px);
}

.batch-live-item-leave-to {
  opacity: 0;
  transform: translateY(8px) scale(0.92);
}

.batch-live-panel-enter-active,
.batch-live-panel-leave-active {
  overflow: hidden;
  transition:
    opacity 0.28s ease,
    max-height 0.34s ease,
    margin 0.34s ease;
}

.batch-live-panel-enter-from,
.batch-live-panel-leave-to {
  max-height: 0;
  margin-block: 0;
  opacity: 0;
}

.batch-live-panel-enter-to,
.batch-live-panel-leave-from {
  max-height: 10rem;
}

@media (prefers-reduced-motion: reduce) {
  .batch-log-row.is-fresh {
    animation: batch-log-flash 1.6s ease-out;
  }
  .batch-live-item-move,
  .batch-live-item-enter-active,
  .batch-live-item-leave-active,
  .batch-live-panel-enter-active,
  .batch-live-panel-leave-active {
    transition: none;
  }
}

.batch-log-row.is-skipped {
  background: color-mix(in srgb, var(--muted) 4%, var(--surface));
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

@media (max-width: 600px) {
  .batch-log-head,
  .batch-log-row {
    grid-template-columns: minmax(0, 0.95fr) minmax(0, 0.65fr) minmax(0, 1.4fr);
    column-gap: 6px;
    padding-inline: 8px;
    font-size: 0.74rem;
  }
  .batch-log-head [role='columnheader']:first-child {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
  .batch-log-row {
    --log-row-max: 3.5rem;
    grid-template-areas: 'who problem status' 'time problem status';
    row-gap: 1px;
    height: auto;
  }
  .batch-log-row.is-skipped {
    grid-template-areas: 'who status status' 'time problem problem';
  }
  .col-time {
    grid-area: time;
    font-size: 0.7rem;
  }
  .batch-log-row .contestant-name,
  .batch-skip-label {
    grid-area: who;
  }
  .batch-log-row .batch-label,
  .batch-skip-path {
    grid-area: problem;
  }
  .col-status,
  .batch-skip-reason {
    grid-area: status;
  }
  .batch-skip-path,
  .batch-skip-reason {
    white-space: normal;
    overflow-wrap: anywhere;
  }
  .col-status > * {
    flex-wrap: wrap;
    gap: 1px 6px;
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
