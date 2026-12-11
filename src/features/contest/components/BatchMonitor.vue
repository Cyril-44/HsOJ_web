<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import { contestApi } from '../api'
import { adminSubmissionApi } from '../../submission/admin-api'
import { getApiErrorMessage } from '../../../shared/api/http'
import PaginationBar from '../../../shared/components/PaginationBar.vue'
import BatchJudgingLog from './BatchJudgingLog.vue'
import BatchScoreboardTable from './BatchScoreboardTable.vue'
import {
  type BatchScoreboardRow,
  type BatchScoreboardSortKey,
  type BatchScoreboardSortDir,
} from '../batch-scoreboard'
import {
  batchLogPageSizes,
  type BatchLogPageSize,
  type BatchReadQuery,
  type ContestBatch,
} from '../types'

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
const view = ref(props.initialView)
const batch = shallowRef<ContestBatch>()
const logPage = ref(1)
const logSize = ref<BatchLogPageSize>(batchLogPageSizes[0])
let logSnapshot: number | undefined
const page = ref(1)
const sort = ref<BatchScoreboardSortKey>('rank')
const order = ref<BatchScoreboardSortDir>('asc')
const error = ref('')
const busy = ref(false)
let request: AbortController | undefined
let autoOpenLogs = true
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
        view: 'logs',
        id: 'logs',
        label: props.contestId ? 'contest.batch.completed' : 'adminBatch.log',
      },
    ] as const,
)
const labels = computed(() => batch.value?.problemLabels ?? [])
const pages = computed(() =>
  Math.ceil((batch.value?.totalContestants ?? 0) / pageSize),
)
const logTotal = computed(() => batch.value?.logPage?.total ?? 0)
const currentLog = computed(() => {
  const result = batch.value
  return result?.logPage?.page === logPage.value &&
    result.logPage.pageSize === logSize.value
    ? result
    : undefined
})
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
  autoOpenLogs = false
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
      : {
          view: 'logs',
          page: logPage.value,
          pageSize: logSize.value,
          snapshot: logPage.value > 1 ? logSnapshot : undefined,
        }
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
    error.value = ''
    batch.value = value
    if (query.view === 'logs') logSnapshot = value.logPage?.snapshot
    emit('snapshot', value)
    if (
      autoOpenLogs &&
      value.totalSolutions === 0 &&
      value.skippedCount > 0 &&
      view.value === 'standings'
    )
      choose('logs')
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
  void refresh()
}
watch([view, page, sort, order, logPage, logSize], reset)
function changeLogSize(size: BatchLogPageSize) {
  logSize.value = size
  logPage.value = 1
}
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
  if (!settled.value && (view.value !== 'logs' || logPage.value === 1))
    void refresh()
}
function refreshVisiblePage() {
  if (view.value === 'logs' && logPage.value > 1 && currentLog.value) return
  void refresh()
}
onMounted(() => {
  void refresh()
  timer = window.setInterval(poll, 2000)
  document.addEventListener('visibilitychange', refreshVisiblePage)
})
onUnmounted(() => {
  request?.abort()
  window.clearInterval(timer)
  document.removeEventListener('visibilitychange', refreshVisiblePage)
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
        :aria-controls="`${prefix}-panel-${tab.id}`"
        @click="choose(tab.view)"
      >
        {{ $t(tab.label) }}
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
      :id="`${prefix}-panel-logs`"
      role="tabpanel"
      :aria-labelledby="`${prefix}-tab-logs`"
    >
      <div class="log-paging">
        <div
          class="log-size"
          role="group"
          :aria-label="$t('pagination.pageSize')"
        >
          <span>{{ $t('pagination.pageSize') }}</span>
          <button
            v-for="size in batchLogPageSizes"
            :key="size"
            type="button"
            :aria-pressed="logSize === size"
            @click="changeLogSize(size)"
          >
            {{ size }}
          </button>
        </div>
        <PaginationBar
          v-model:page="logPage"
          :pages="Math.ceil(logTotal / logSize)"
          :total="logTotal"
        />
      </div>
      <BatchJudgingLog
        :key="`${logPage}-${logSize}`"
        :logs="currentLog?.logs ?? []"
        :active-programs="
          logPage === 1 ? (currentLog?.activePrograms ?? []) : []
        "
        :loading="busy && !currentLog"
        :label="$t(tabs[1].label)"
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
.log-paging {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 0.4rem 1rem;
  padding: 0.35rem 0;
}
.log-paging :deep(.pagination-bar) {
  margin: 0;
}
.log-size {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  color: var(--muted);
  font-size: 0.82rem;
}
.log-size span {
  margin-inline-end: 0.45rem;
}
.log-size button {
  padding: 0.25rem 0.5rem;
  font: inherit;
  border: 0;
  border-radius: 4px;
  color: inherit;
  background: transparent;
  cursor: pointer;
}
.log-size button:hover {
  background: var(--surface-muted);
}
.log-size button[aria-pressed='true'] {
  background: color-mix(in srgb, var(--primary) 15%, transparent);
  color: var(--primary);
  font-weight: 650;
}
.monitor-error {
  color: var(--danger);
  margin: 0.4rem 0;
}
</style>
