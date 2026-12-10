<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { contestApi } from '../api'
import { adminSubmissionApi } from '../../submission/admin-api'
import { getApiErrorMessage } from '../../../shared/api/http'
import PaginationBar from '../../../shared/components/PaginationBar.vue'
import BatchJudgingLog from './BatchJudgingLog.vue'
import BatchScoreboardTable from './BatchScoreboardTable.vue'
import {
  createBatchLogLedger,
  reconcileBatchLogLedger,
  type BatchScoreboardRow,
  type BatchScoreboardSortKey,
  type BatchScoreboardSortDir,
} from '../batch-log-model'
import type { BatchReadQuery, ContestBatch } from '../types'

const props = withDefaults(
  defineProps<{
    batchId: string
    contestId?: string
    active?: boolean
    initialView?: BatchReadQuery['view']
  }>(),
  { active: true, initialView: 'standings' },
)
const emit = defineEmits<{
  snapshot: [batch: ContestBatch]
  view: [view: BatchReadQuery['view']]
}>()
const { t } = useI18n()
const view = ref(props.initialView)
const batch = shallowRef<ContestBatch>()
const ledger = ref(createBatchLogLedger())
const page = ref(1)
const sort = ref<BatchScoreboardSortKey>('rank')
const order = ref<BatchScoreboardSortDir>('asc')
const error = ref('')
const busy = ref(false)
let request: AbortController | undefined
let after = 0
let timer: number
const pageSize = 50
const prefix = computed(() =>
  props.contestId ? 'contest-batch' : 'admin-batch',
)
const tabs = computed(
  () =>
    [
      {
        view: 'standings',
        id: props.contestId ? 'scoreboard' : 'contestants',
        label: props.contestId
          ? 'contest.batch.scoreboard'
          : 'adminBatch.contestantsTab',
      },
      {
        view: 'results',
        id: 'logs',
        label: props.contestId ? 'contest.batch.completed' : 'adminBatch.log',
      },
      { view: 'skipped', id: 'skipped', label: 'contest.batch.skipped' },
    ] as const,
)
const labels = computed(() => batch.value?.problemLabels ?? [])
const pages = computed(() =>
  Math.ceil((batch.value?.totalContestants ?? 0) / pageSize),
)
const settled = computed(() =>
  ['done', 'terminated', 'failed'].includes(batch.value?.status ?? ''),
)

const scoreboard = computed<BatchScoreboardRow[]>(() => {
  const current = batch.value
  if (!current || view.value !== 'standings') return []
  const positions = new Map(labels.value.map((label, i) => [label, i]))
  const active = new Map(
    current.activePrograms.map((p) => [
      p.submissionId ?? JSON.stringify([p.contestant, p.label]),
      p,
    ]),
  )
  const rows = new Map<string, BatchScoreboardRow>()
  for (const entry of current.entries ?? []) {
    let row = rows.get(entry.contestant)
    if (!row) {
      row = {
        rank: entry.rank,
        contestant: entry.contestant,
        totalScore: 0,
        cells: labels.value.map((label) => ({
          label,
          present: false,
          status: '',
          verdict: '',
          score: 0,
          maxScore: 0,
        })),
      }
      rows.set(entry.contestant, row)
    }
    const pos = positions.get(entry.label)
    if (pos === undefined) continue
    const live = active.get(
      entry.submissionId ?? JSON.stringify([entry.contestant, entry.label]),
    )
    row.cells[pos] = {
      ...entry,
      present: true,
      active: entry.status === 'running' ? live : undefined,
    }
    row.totalScore += entry.score
  }
  return Array.from(rows.values())
})

function choose(next: BatchReadQuery['view']) {
  if (view.value === next) return
  view.value = next
  emit('view', next)
}
function changeSort(key: BatchScoreboardSortKey, dir: BatchScoreboardSortDir) {
  sort.value = key
  order.value = dir
  page.value = 1
}
async function refresh() {
  if (!props.active || document.hidden || busy.value || !props.batchId) return
  const controller = new AbortController()
  request = controller
  busy.value = true
  const query: BatchReadQuery =
    view.value === 'standings'
      ? {
          view: 'standings',
          page: page.value,
          sort: sort.value,
          order: order.value,
        }
      : { view: view.value, after }
  try {
    const value = props.contestId
      ? await contestApi.batchTest(
          props.contestId,
          props.batchId,
          query,
          controller.signal,
        )
      : await adminSubmissionApi.batchLog(
          props.batchId,
          query,
          controller.signal,
        )
    if (controller.signal.aborted || value.id !== props.batchId) return
    if (
      query.view !== 'standings' &&
      value.hasMore &&
      value.nextCursor <= after
    )
      throw new Error(t('contest.batch.invalidLogCursor'))
    error.value = ''
    batch.value = value
    if (query.view !== 'standings') {
      // Each feed owns its cursor. Only newly received log rows are reconciled.
      reconcileBatchLogLedger(ledger.value, {
        logs: value.logs,
        activePrograms: query.view === 'results' ? value.activePrograms : [],
        batchDone: settled.value,
        hasMore: value.hasMore,
      })
      after = value.nextCursor
    }
    emit('snapshot', value)
    if (
      value.totalSolutions === 0 &&
      value.skippedCount > 0 &&
      view.value === 'standings'
    )
      choose('skipped')
  } catch (cause) {
    if (!controller.signal.aborted) error.value = getApiErrorMessage(cause)
  } finally {
    if (request === controller) busy.value = false
  }
}
function reset() {
  request?.abort()
  request = undefined
  busy.value = false
  after = 0
  ledger.value = createBatchLogLedger()
  void refresh()
}
watch([view, page, sort, order], reset)
watch(
  () => props.initialView,
  (next) => {
    view.value = next
  },
)
watch(
  () => props.active,
  (active) => {
    if (!active) {
      request?.abort()
      request = undefined
      busy.value = false
    } else void refresh()
  },
)
function poll() {
  if (!settled.value) void refresh()
}
onMounted(() => {
  void refresh()
  timer = window.setInterval(poll, 2000)
  document.addEventListener('visibilitychange', poll)
})
onUnmounted(() => {
  request?.abort()
  window.clearInterval(timer)
  document.removeEventListener('visibilitychange', poll)
})
defineExpose({ reload: reset })
</script>

<template>
  <div class="batch-monitor">
    <div
      class="monitor-tabs"
      role="tablist"
      :aria-label="$t('contest.batch.title')"
    >
      <button
        v-for="tab in tabs"
        :id="`${prefix}-tab-${tab.id}`"
        :key="tab.view"
        type="button"
        role="tab"
        :aria-selected="view === tab.view"
        :title="
          tab.view === 'skipped'
            ? t('contest.batch.skippedCount', {
                count: batch?.skippedCount ?? 0,
              })
            : undefined
        "
        :aria-controls="`${prefix}-panel-${tab.id}`"
        @click="choose(tab.view)"
      >
        {{ $t(tab.label)
        }}<template v-if="tab.view === 'skipped' && batch?.skippedCount">
          ({{ batch.skippedCount }})</template
        >
      </button>
    </div>
    <p v-if="error" role="alert" class="monitor-error">
      {{ error }}
      <button type="button" @click="refresh">{{ $t('common.retry') }}</button>
    </p>
    <section
      v-if="view === 'standings'"
      :id="`${prefix}-panel-${tabs[0].id}`"
      role="tabpanel"
      :aria-labelledby="`${prefix}-tab-${tabs[0].id}`"
    >
      <BatchScoreboardTable
        :rows="scoreboard"
        :labels="labels"
        :sort-key="sort"
        :sort-dir="order"
        :loading="busy"
        @sort="changeSort"
      />
      <PaginationBar
        v-model:page="page"
        :pages="pages"
        :total="batch?.totalContestants"
      />
    </section>
    <section
      v-else
      :id="`${prefix}-panel-${view === 'results' ? 'logs' : 'skipped'}`"
      role="tabpanel"
      :aria-labelledby="`${prefix}-tab-${view === 'results' ? 'logs' : 'skipped'}`"
    >
      <BatchJudgingLog
        :key="view"
        :follow-latest="view === 'results'"
        :aria-label="$t(view === 'skipped' ? tabs[2].label : tabs[1].label)"
        :rows="ledger.rows"
        :loading="busy"
        :has-more="batch?.hasMore"
        :loading-more="busy"
        @load-more="refresh"
      />
    </section>
  </div>
</template>

<style scoped>
.batch-monitor {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 0.5rem;
  min-width: 0;
}
.batch-monitor > section {
  min-width: 0;
}
.monitor-tabs {
  display: flex;
  gap: 0.25rem;
  border-bottom: 1px solid var(--border);
}
.monitor-tabs button {
  padding: 0.4rem 0.75rem;
  border: 0;
  border-bottom: 2px solid transparent;
  border-radius: 0;
  background: transparent;
  color: var(--muted);
  cursor: pointer;
}
.monitor-tabs button[aria-selected='true'] {
  border-color: var(--primary);
  color: var(--primary);
  font-weight: 600;
}
.monitor-tabs button:hover {
  background: var(--surface-muted);
}
.monitor-error {
  color: var(--danger);
  margin: 0.4rem 0;
}
</style>
