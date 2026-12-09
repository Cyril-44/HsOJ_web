<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import VerdictBadge from '../../../shared/components/VerdictBadge.vue'
import { formatScore } from '../../../shared/format/score'
import {
  defaultSortDirection,
  sortScoreboardRows,
  type BatchScoreboardRow,
  type BatchScoreboardSortDir,
  type BatchScoreboardSortKey,
} from '../batch-log-model'

const props = withDefaults(
  defineProps<{
    rows: BatchScoreboardRow[]
    labels: string[]
    loading?: boolean
    emptyMessage?: string
  }>(),
  {
    loading: false,
    emptyMessage: '',
  },
)

const { t } = useI18n()

const sortKey = ref<BatchScoreboardSortKey>('rank')
const sortDir = ref<BatchScoreboardSortDir>('asc')

const rankUpContestants = ref<Record<string, true>>({})
const updatedCellKeys = ref<Record<string, true>>({})
const prevRanks = new Map<string, number>()
const prevCellSig = new Map<string, string>()
let pulseTimer = 0

function onSort(key: BatchScoreboardSortKey) {
  if (sortKey.value === key) {
    sortDir.value = sortDir.value === 'asc' ? 'desc' : 'asc'
  } else {
    sortKey.value = key
    sortDir.value = defaultSortDirection(key)
  }
}

function ariaSortFor(
  key: BatchScoreboardSortKey,
): 'ascending' | 'descending' | 'none' {
  if (sortKey.value !== key) return 'none'
  return sortDir.value === 'asc' ? 'ascending' : 'descending'
}

function sortArrow(key: BatchScoreboardSortKey): string {
  if (sortKey.value !== key) return '↕'
  return sortDir.value === 'asc' ? '↑' : '↓'
}

function scoreTone(score: number, maxScore: number) {
  if (!Number.isFinite(score) || !Number.isFinite(maxScore) || maxScore <= 0)
    return 'neutral'
  if (score >= maxScore) return 'full'
  if (score > 0) return 'partial'
  return 'zero'
}

function activeVerdict(phase?: string): 'compiling' | 'running' {
  return phase === 'compiling' ? 'compiling' : 'running'
}

function activeProgress(active?: { completed: number; total: number }): number {
  if (!active || !(active.total > 0)) return 0
  return active.completed / active.total
}

watch(
  () => props.rows,
  (rows) => {
    if (rows.length === 0) {
      prevRanks.clear()
      prevCellSig.clear()
      return
    }
    const nextRankUps: Record<string, true> = {}
    const nextCells: Record<string, true> = {}
    const hadBaseline = prevRanks.size > 0

    for (const row of rows) {
      const cKey = row.contestant.toLowerCase()
      const oldRank = prevRanks.get(cKey)
      if (hadBaseline && oldRank !== undefined && row.rank < oldRank) {
        nextRankUps[cKey] = true
      }
      prevRanks.set(cKey, row.rank)

      for (const cell of row.cells) {
        if (!cell.present) continue
        const key = `${cKey}\x00${cell.label.toLowerCase()}`
        const sig = `${cell.status}:${cell.verdict}:${cell.score}:${cell.active?.completed ?? ''}`
        const oldSig = prevCellSig.get(key)
        if (hadBaseline && oldSig !== undefined && oldSig !== sig) {
          nextCells[key] = true
        }
        prevCellSig.set(key, sig)
      }
    }

    if (Object.keys(nextRankUps).length || Object.keys(nextCells).length) {
      rankUpContestants.value = { ...rankUpContestants.value, ...nextRankUps }
      updatedCellKeys.value = { ...updatedCellKeys.value, ...nextCells }
      if (pulseTimer) window.clearTimeout(pulseTimer)
      pulseTimer = window.setTimeout(() => {
        rankUpContestants.value = {}
        updatedCellKeys.value = {}
      }, 1100)
    }
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  if (pulseTimer) window.clearTimeout(pulseTimer)
})

const sortedRows = computed(() =>
  sortScoreboardRows(props.rows, sortKey.value, sortDir.value),
)
</script>

<template>
  <p v-if="sortedRows.length === 0" class="empty-state">
    {{
      loading
        ? $t('contest.batch.loading')
        : emptyMessage || $t('contest.batch.noLogs')
    }}
  </p>
  <div v-else class="batch-scoreboard-scroll" tabindex="0">
    <table class="batch-scoreboard-table">
      <thead>
        <tr>
          <th class="col-rank" :aria-sort="ariaSortFor('rank')">
            <button
              type="button"
              class="sort-header-btn"
              :class="{ 'is-active': sortKey === 'rank' }"
              data-sort-key="rank"
              :aria-label="t('contest.batch.sortBy', { col: '#' })"
              @click="onSort('rank')"
            >
              <span class="sort-header-label">#</span>
              <span class="sort-arrow" aria-hidden="true">{{
                sortArrow('rank')
              }}</span>
            </button>
          </th>
          <th :aria-sort="ariaSortFor('contestant')">
            <button
              type="button"
              class="sort-header-btn"
              :class="{ 'is-active': sortKey === 'contestant' }"
              data-sort-key="contestant"
              :aria-label="
                t('contest.batch.sortBy', {
                  col: $t('contest.batch.contestantCode'),
                })
              "
              @click="onSort('contestant')"
            >
              <span class="sort-header-label">{{
                $t('contest.batch.contestantCode')
              }}</span>
              <span class="sort-arrow" aria-hidden="true">{{
                sortArrow('contestant')
              }}</span>
            </button>
          </th>
          <th class="col-total" :aria-sort="ariaSortFor('total')">
            <button
              type="button"
              class="sort-header-btn"
              :class="{ 'is-active': sortKey === 'total' }"
              data-sort-key="total"
              :aria-label="
                t('contest.batch.sortBy', {
                  col: $t('contest.batch.totalScore'),
                })
              "
              @click="onSort('total')"
            >
              <span class="sort-header-label">{{
                $t('contest.batch.totalScore')
              }}</span>
              <span class="sort-arrow" aria-hidden="true">{{
                sortArrow('total')
              }}</span>
            </button>
          </th>
          <th
            v-for="label in labels"
            :key="label"
            :aria-sort="ariaSortFor(`problem:${label}`)"
          >
            <button
              type="button"
              class="sort-header-btn"
              :class="{ 'is-active': sortKey === `problem:${label}` }"
              :data-sort-key="`problem:${label}`"
              :aria-label="t('contest.batch.sortBy', { col: label })"
              @click="onSort(`problem:${label}`)"
            >
              <span class="sort-header-label">{{ label }}</span>
              <span class="sort-arrow" aria-hidden="true">{{
                sortArrow(`problem:${label}`)
              }}</span>
            </button>
          </th>
        </tr>
      </thead>
      <TransitionGroup tag="tbody" name="scoreboard-roll">
        <tr
          v-for="row in sortedRows"
          :key="row.contestant.toLowerCase()"
          :class="{
            'is-rank-up': rankUpContestants[row.contestant.toLowerCase()],
          }"
        >
          <td class="col-rank">{{ row.rank }}</td>
          <th scope="row" class="col-contestant">{{ row.contestant }}</th>
          <td class="col-total">
            <strong>{{ formatScore(row.totalScore) }}</strong>
          </td>
          <td
            v-for="cell in row.cells"
            :key="cell.label"
            :class="{
              'is-cell-updated':
                updatedCellKeys[
                  `${row.contestant.toLowerCase()}\x00${cell.label.toLowerCase()}`
                ],
            }"
          >
            <span v-if="!cell.present" class="muted">—</span>

            <RouterLink
              v-else-if="cell.active && (cell.active.submissionId || cell.submissionId)"
              class="board-status-link"
              :to="`/submissions/${encodeURIComponent((cell.active.submissionId || cell.submissionId)!)}`"
            >
              <VerdictBadge
                size="sm"
                status="running"
                :verdict="activeVerdict(cell.active.phase)"
                :progress="activeProgress(cell.active)"
              />
              <span class="board-progress-count"
                >{{ cell.active.completed }}/{{ cell.active.total }}</span
              >
            </RouterLink>
            <span v-else-if="cell.active" class="board-status-static">
              <VerdictBadge
                size="sm"
                status="running"
                :verdict="activeVerdict(cell.active.phase)"
                :progress="activeProgress(cell.active)"
              />
              <span class="board-progress-count"
                >{{ cell.active.completed }}/{{ cell.active.total }}</span
              >
            </span>

            <RouterLink
              v-else-if="
                (cell.status === 'queued' || cell.status === 'running') &&
                cell.submissionId
              "
              class="board-status-link"
              :to="`/submissions/${encodeURIComponent(cell.submissionId)}`"
            >
              <VerdictBadge
                size="sm"
                :status="cell.status"
                :verdict="
                  cell.status === 'queued'
                    ? 'queued'
                    : activeVerdict(cell.verdict)
                "
                :progress="cell.status === 'running' ? 0 : null"
              />
            </RouterLink>
            <span
              v-else-if="cell.status === 'queued' || cell.status === 'running'"
              class="board-status-static"
            >
              <VerdictBadge
                size="sm"
                :status="cell.status"
                :verdict="
                  cell.status === 'queued'
                    ? 'queued'
                    : activeVerdict(cell.verdict)
                "
                :progress="cell.status === 'running' ? 0 : null"
              />
            </span>

            <RouterLink
              v-else-if="cell.submissionId"
              class="board-status-link"
              :to="`/submissions/${encodeURIComponent(cell.submissionId)}`"
            >
              <VerdictBadge
                size="sm"
                :status="cell.status"
                :verdict="cell.verdict"
              />
              <strong
                class="board-score"
                :class="`board-score--${scoreTone(cell.score, cell.maxScore)}`"
                >{{ formatScore(cell.score)
                }}<small v-if="cell.maxScore > 0">
                  / {{ formatScore(cell.maxScore) }}</small
                ></strong
              >
            </RouterLink>
            <span v-else class="board-status-static">
              <VerdictBadge
                size="sm"
                :status="cell.status"
                :verdict="cell.verdict"
              />
              <strong
                class="board-score"
                :class="`board-score--${scoreTone(cell.score, cell.maxScore)}`"
                >{{ formatScore(cell.score)
                }}<small v-if="cell.maxScore > 0">
                  / {{ formatScore(cell.maxScore) }}</small
                ></strong
              >
            </span>
          </td>
        </tr>
      </TransitionGroup>
    </table>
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

.batch-scoreboard-scroll {
  overflow-x: auto;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--surface);
  overscroll-behavior-inline: contain;
}

.batch-scoreboard-table {
  width: max-content;
  min-width: 100%;
  border-collapse: separate;
  border-spacing: 0;
  font-size: 0.84rem;
}

.batch-scoreboard-table th,
.batch-scoreboard-table td {
  padding: 8px 10px;
  border-bottom: 1px solid var(--border);
  text-align: left;
  white-space: nowrap;
}

.batch-scoreboard-table tbody tr {
  transition: background-color 0.35s ease;
}

.batch-scoreboard-table tbody tr:last-child th,
.batch-scoreboard-table tbody tr:last-child td {
  border-bottom: 0;
}

.batch-scoreboard-table thead th {
  color: var(--muted);
  font-weight: 600;
  background: color-mix(in srgb, var(--muted) 5%, var(--surface));
}

.sort-header-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 4px;
  margin: -2px -4px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: inherit;
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}

.sort-header-btn:hover {
  color: var(--text);
  background: color-mix(in srgb, var(--primary) 8%, transparent);
}

.sort-header-btn.is-active {
  color: var(--primary);
}

.sort-arrow {
  font-size: 0.74rem;
  opacity: 0.75;
}

.sort-header-btn.is-active .sort-arrow {
  opacity: 1;
}

.col-rank,
.col-total {
  font-variant-numeric: tabular-nums;
}

.col-contestant {
  font-weight: 600;
}

.board-status-link,
.board-status-static {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 2px 4px;
  margin: -2px -4px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: inherit;
  text-decoration: none;
  white-space: nowrap;
}

.board-status-link {
  cursor: pointer;
  transition: background-color 0.15s ease;
}

.board-status-link:hover {
  background: color-mix(in srgb, var(--primary) 10%, transparent);
}

.board-progress-count {
  color: var(--muted);
  font-size: 0.78rem;
  font-variant-numeric: tabular-nums;
}

.board-score {
  font-variant-numeric: tabular-nums;
}

.board-score small {
  color: var(--muted);
  font-weight: 500;
}

.board-score--full {
  color: #2f9e6e;
}

.board-score--partial {
  color: #b8860b;
}

.board-score--zero {
  color: var(--danger, #dc2626);
}

.scoreboard-roll-move {
  transition: transform 0.48s cubic-bezier(0.22, 1, 0.36, 1);
}

.is-rank-up {
  animation: scoreboard-rank-pulse 1.05s ease;
}

.is-cell-updated {
  animation: scoreboard-cell-pulse 1.05s ease;
}

@keyframes scoreboard-rank-pulse {
  0% {
    background-color: color-mix(in srgb, #2f9e6e 18%, transparent);
  }
  100% {
    background-color: transparent;
  }
}

@keyframes scoreboard-cell-pulse {
  0% {
    background-color: color-mix(in srgb, var(--primary) 16%, transparent);
  }
  100% {
    background-color: transparent;
  }
}

@media (prefers-reduced-motion: reduce) {
  .scoreboard-roll-move {
    transition: none;
  }
  .is-rank-up,
  .is-cell-updated {
    animation: none;
  }
}
</style>
