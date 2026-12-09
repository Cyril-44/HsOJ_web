<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { contestApi } from '../api'
import { buildContestStatisticsSheets } from '../contest-statistics-export'
import type {
  ContestBatch,
  ContestRules,
  ContestStatistics,
  ContestStatisticsRow,
} from '../types'
import { languageDisplayName } from '../../problem/problem-languages'
import { getApiErrorMessage } from '../../../shared/api/http'
import EChartBox from '../../../shared/components/EChartBox.vue'
import { triggerXlsxDownload } from '../../../shared/export/xlsx'
import { formatScore } from '../../../shared/format/score'
import { notify } from '../../../shared/notifications/notifications'

const props = defineProps<{
  contest: ContestRules
  active: boolean
  batchId?: string
}>()

const emit = defineEmits<{
  'update:batchId': [batchId: string]
}>()

const { t } = useI18n()

const canOfficial = computed(
  () =>
    props.contest.permissions?.manage === true ||
    props.contest.permissions?.scoreboard === true,
)
const canBatch = computed(
  () =>
    props.contest.permissions?.manage === true ||
    props.contest.permissions?.batchTest === true,
)

const sourceMode = ref<'official' | 'batch'>(
  props.batchId && canBatch.value
    ? 'batch'
    : canOfficial.value
      ? 'official'
      : 'batch',
)
const selectedBatchId = ref(props.batchId ?? '')
const batches = ref<ContestBatch[]>([])
const loadingBatches = ref(false)
const batchTotal = ref(0)
const batchPage = ref(1)
const loadingMoreBatches = ref(false)

function extractErrorCode(error: unknown): string {
  const details = (
    error as { response?: { data?: { error?: { code?: string } } } }
  )?.response?.data?.error
  return details?.code ?? ''
}

const stats = ref<ContestStatistics | null>(null)
const loading = ref(false)
const exporting = ref(false)
const hidden = ref(false)
const errorMessage = ref('')
const loadedOnce = ref(false)

const prefixTarget = ref<string>('TOTAL')
const prefixGranularity = ref<'buckets' | 'exact'>('buckets')
const contestantSearch = ref('')
const sortKey = ref<string>('rank')
const sortDir = ref<'asc' | 'desc'>('asc')

function formatPercent(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0.0%'
  return `${value.toFixed(1)}%`
}

function formatRatio(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0.0%'
  return `${(value * 100).toFixed(1)}%`
}

function batchOptionLabel(b: ContestBatch): string {
  const time = new Date(b.createdAt).toLocaleString()
  return `${b.name ? `${b.name} · ` : ''}${b.ownerName ? `${b.ownerName} · ` : ''}#${b.id.slice(0, 8)} · ${t(`contest.batch.status.${b.status}`)} · ${time}`
}

async function ensureBatchesLoaded() {
  if (!canBatch.value || loadingBatches.value) return
  loadingBatches.value = true
  try {
    const res = await contestApi.batchTests(props.contest.id, {
      page: 1,
      pageSize: 20,
    })
    batches.value = res.items.filter((item) =>
      ['queued', 'running', 'done'].includes(item.status),
    )
    batchTotal.value = res.total
    batchPage.value = res.page
    if (!selectedBatchId.value && batches.value.length > 0) {
      const done = batches.value.find((item) => item.status === 'done')
      selectedBatchId.value = (done ?? batches.value[0])!.id
      if (sourceMode.value === 'batch') {
        emit('update:batchId', selectedBatchId.value)
      }
    }
  } catch {
    batches.value = []
  } finally {
    loadingBatches.value = false
  }
}

async function loadMoreBatchRuns() {
  if (loadingMoreBatches.value || batchPage.value * 20 >= batchTotal.value) return
  loadingMoreBatches.value = true
  try {
    const res = await contestApi.batchTests(props.contest.id, {
      page: batchPage.value + 1,
      pageSize: 20,
    })
    const ids = new Set(batches.value.map((item) => item.id))
    batches.value.push(
      ...res.items.filter(
        (item) =>
          !ids.has(item.id) &&
          ['queued', 'running', 'done'].includes(item.status),
      ),
    )
    batchPage.value = res.page
    batchTotal.value = res.total
    errorMessage.value = ''
  } catch (cause) {
    errorMessage.value = getApiErrorMessage(cause)
  } finally {
    loadingMoreBatches.value = false
  }
}

async function loadStatistics() {
  if (!props.active) return
  if (sourceMode.value === 'batch' && !selectedBatchId.value) {
    await ensureBatchesLoaded()
    if (!selectedBatchId.value) {
      stats.value = null
      errorMessage.value = ''
      hidden.value = false
      loadedOnce.value = true
      return
    }
  }

  loading.value = true
  errorMessage.value = ''
  hidden.value = false
  try {
    const res = await contestApi.statistics(
      props.contest.id,
      sourceMode.value === 'batch' && selectedBatchId.value
        ? { batchId: selectedBatchId.value }
        : {},
    )
    stats.value = res
    loadedOnce.value = true
  } catch (err) {
    stats.value = null
    if (extractErrorCode(err) === 'scoreboard_hidden') {
      hidden.value = true
    } else {
      errorMessage.value = getApiErrorMessage(err)
    }
  } finally {
    loading.value = false
  }
}

async function handleExportXlsx() {
  if (!stats.value || exporting.value) return
  exporting.value = true
  try {
    const sheets = buildContestStatisticsSheets(stats.value)
    const suffix =
      stats.value.source === 'batch' && stats.value.batchId
        ? `batch-${stats.value.batchId.slice(0, 8)}`
        : 'official'
    await triggerXlsxDownload(
      `contest-${props.contest.id}-${suffix}-statistics.xlsx`,
      sheets,
    )
    notify(t('statistics.exportSuccess'), 'success')
  } catch (err) {
    notify(getApiErrorMessage(err), 'error')
  } finally {
    exporting.value = false
  }
}

function selectSource(next: 'official' | 'batch') {
  if (sourceMode.value === next) return
  sourceMode.value = next
  if (next === 'official') {
    emit('update:batchId', '')
  } else if (selectedBatchId.value) {
    emit('update:batchId', selectedBatchId.value)
  }
  void loadStatistics()
}

function handleBatchSelectChange(nextId: string) {
  selectedBatchId.value = nextId
  emit('update:batchId', nextId)
  void loadStatistics()
}

function toggleSort(key: string) {
  if (sortKey.value === key) {
    sortDir.value = sortDir.value === 'asc' ? 'desc' : 'asc'
  } else {
    sortKey.value = key
    sortDir.value = key === 'rank' ? 'asc' : 'desc'
  }
}

function cellForProblem(row: ContestStatisticsRow, label: string) {
  return row.problems.find((item) => item.label === label)
}

function cellToneClass(row: ContestStatisticsRow, label: string): string {
  const cell = cellForProblem(row, label)
  if (!cell) return ''
  if (cell.frozen) return 'cell-frozen'
  if (cell.isSolved || (cell.maxScore > 0 && cell.score >= cell.maxScore)) {
    return 'cell-full'
  }
  if (cell.score > 0) return 'cell-partial'
  return 'cell-zero'
}

const sortedContestants = computed(() => {
  const rows = stats.value?.contestants ?? []
  const keyword = contestantSearch.value.trim().toLowerCase()
  const filtered = keyword
    ? rows.filter((row) =>
        `${row.displayName} ${row.contestantKey}`.toLowerCase().includes(keyword),
      )
    : rows
  const dir = sortDir.value === 'asc' ? 1 : -1
  const key = sortKey.value
  return [...filtered].sort((a, b) => {
    let av = 0
    let bv = 0
    if (key === 'rank') {
      av = a.rank
      bv = b.rank
    } else if (key === 'totalScore') {
      av = a.totalScore
      bv = b.totalScore
    } else if (key === 'solvedCount') {
      av = a.solvedCount
      bv = b.solvedCount
    } else if (key === 'penaltyMinutes') {
      av = a.penaltyMinutes
      bv = b.penaltyMinutes
    } else {
      av = cellForProblem(a, key)?.score ?? -1
      bv = cellForProblem(b, key)?.score ?? -1
    }
    if (av !== bv) return (av - bv) * dir
    return a.rank - b.rank
  })
})

const selectedPrefixRows = computed(() => {
  const s = stats.value
  if (!s) return []
  const problem =
    prefixTarget.value === 'TOTAL'
      ? null
      : s.problems.find((p) => p.label === prefixTarget.value)
  if (prefixGranularity.value === 'exact') {
    const points = problem ? problem.prefixSuffix : s.totalPrefixSuffix
    return points.map((pt) => ({
      key: String(pt.score),
      label: formatScore(pt.score),
      count: pt.count,
      percent: pt.percent,
      prefixCount: pt.prefixCount,
      prefixPercent: pt.prefixPercent,
      suffixCount: pt.suffixCount,
      suffixPercent: pt.suffixPercent,
    }))
  }
  const buckets = problem ? problem.buckets : s.totalBuckets
  return buckets.map((b) => ({
    key: b.key,
    label: b.label,
    count: b.count,
    percent: b.percent,
    prefixCount: b.prefixCount,
    prefixPercent: b.prefixPercent,
    suffixCount: b.suffixCount,
    suffixPercent: b.suffixPercent,
  }))
})

const problemChartOption = computed<Record<string, unknown>>(() => {
  const problems = stats.value?.problems ?? []
  return {
    tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
    legend: {
      top: 0,
      type: 'scroll',
      data: [
        t('statistics.averageScore'),
        t('contest.statistics.solveRate'),
      ],
    },
    grid: { top: 52, left: 48, right: 56, bottom: 32 },
    xAxis: {
      type: 'category',
      data: problems.map((p) => p.label),
    },
    yAxis: [
      {
        type: 'value',
        name: t('statistics.score'),
      },
      {
        type: 'value',
        name: '%',
        min: 0,
        max: 100,
        axisLabel: { formatter: '{value}%' },
      },
    ],
    series: [
      {
        name: t('statistics.averageScore'),
        type: 'bar',
        data: problems.map((p) => Number(p.averageScore.toFixed(1))),
        itemStyle: { color: '#3b82f6', borderRadius: [4, 4, 0, 0] },
      },
      {
        name: t('contest.statistics.solveRate'),
        type: 'line',
        yAxisIndex: 1,
        data: problems.map((p) => Number(p.solveRate.toFixed(1))),
        itemStyle: { color: '#16a34a' },
      },
    ],
  }
})

const prefixSuffixChartOption = computed<Record<string, unknown>>(() => {
  const rows = selectedPrefixRows.value
  return {
    tooltip: { trigger: 'axis' },
    legend: {
      top: 0,
      type: 'scroll',
      data: [
        t('statistics.count'),
        t('contest.statistics.prefixLabel'),
        t('contest.statistics.suffixLabel'),
      ],
    },
    grid: { top: 52, left: 48, right: 56, bottom: 48 },
    xAxis: {
      type: 'category',
      data: rows.map((r) => r.label),
      axisLabel: {
        interval: rows.length > 14 ? 'auto' : 0,
        rotate: rows.length > 8 ? 24 : 0,
      },
    },
    yAxis: [
      {
        type: 'value',
        name: t('statistics.count'),
        minInterval: 1,
      },
      {
        type: 'value',
        name: '%',
        min: 0,
        max: 100,
        axisLabel: { formatter: '{value}%' },
      },
    ],
    series: [
      {
        name: t('statistics.count'),
        type: 'bar',
        data: rows.map((r) => r.count),
        itemStyle: { color: '#6366f1', borderRadius: [4, 4, 0, 0] },
      },
      {
        name: t('contest.statistics.prefixLabel'),
        type: 'line',
        yAxisIndex: 1,
        data: rows.map((r) => Number(r.prefixPercent.toFixed(1))),
        itemStyle: { color: '#f59e0b' },
      },
      {
        name: t('contest.statistics.suffixLabel'),
        type: 'line',
        yAxisIndex: 1,
        data: rows.map((r) => Number(r.suffixPercent.toFixed(1))),
        itemStyle: { color: '#10b981' },
      },
    ],
  }
})

const languageChartOption = computed<Record<string, unknown>>(() => {
  const langs = stats.value?.languages ?? []
  return {
    tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
    legend: {
      top: 0,
      type: 'scroll',
      data: [
        t('problem.statistics.submissions'),
        t('problem.statistics.accepted'),
      ],
    },
    grid: { top: 50, left: 48, right: 20, bottom: 38 },
    xAxis: {
      type: 'category',
      data: langs.map((l) => languageDisplayName(l.language)),
      axisLabel: { interval: 0 },
    },
    yAxis: {
      type: 'value',
      minInterval: 1,
    },
    series: [
      {
        name: t('problem.statistics.submissions'),
        type: 'bar',
        data: langs.map((l) => l.submissionCount),
        itemStyle: { color: '#6366f1', borderRadius: [4, 4, 0, 0] },
      },
      {
        name: t('problem.statistics.accepted'),
        type: 'bar',
        data: langs.map((l) => l.acceptedCount),
        itemStyle: { color: '#16a34a', borderRadius: [4, 4, 0, 0] },
      },
    ],
  }
})

watch(
  () => props.batchId,
  (next) => {
    if (next && next !== selectedBatchId.value) {
      selectedBatchId.value = next
      sourceMode.value = 'batch'
      if (props.active) void loadStatistics()
    }
  },
)

watch(
  () => props.active,
  (active) => {
    if (active && !loadedOnce.value) {
      if (canBatch.value) void ensureBatchesLoaded()
      void loadStatistics()
    }
  },
)

onMounted(() => {
  if (props.active) {
    if (canBatch.value) void ensureBatchesLoaded()
    void loadStatistics()
  }
})
</script>

<template>
  <section class="contest-stats">
    <div class="contest-stats-toolbar">
      <div class="contest-stats-controls">
        <div
          v-if="canOfficial || canBatch"
          class="stats-segmented"
          role="group"
        >
          <button
            v-if="canOfficial"
            type="button"
            class="stats-seg-btn"
            :class="{ active: sourceMode === 'official' }"
            @click="selectSource('official')"
          >
            {{ $t('contest.statistics.officialSource') }}
          </button>
          <button
            v-if="canBatch"
            type="button"
            class="stats-seg-btn"
            :class="{ active: sourceMode === 'batch' }"
            @click="selectSource('batch')"
          >
            {{ $t('contest.statistics.batchSource') }}
          </button>
        </div>

        <label
          v-if="sourceMode === 'batch'"
          class="batch-select-wrap"
        >
          <span class="sr-only">{{ $t('contest.batch.selectRun') }}</span>
          <select
            :value="selectedBatchId"
            :disabled="loadingBatches || batches.length === 0"
            @change="
              handleBatchSelectChange(
                ($event.target as HTMLSelectElement).value,
              )
            "
          >
            <option v-if="!selectedBatchId" disabled value="">
              {{ $t('contest.batch.selectRun') }}
            </option>
            <option
              v-for="item in batches"
              :key="item.id"
              :value="item.id"
            >
              {{ batchOptionLabel(item) }}
            </option>
          </select>
          <button
            v-if="batchPage * 20 < batchTotal"
            type="button"
            class="text-button"
            :disabled="loadingMoreBatches"
            @click="loadMoreBatchRuns"
          >
            {{ loadingMoreBatches ? $t('contest.batch.loading') : $t('contest.batch.loadMoreRuns') }}
          </button>
        </label>
      </div>

      <button
        type="button"
        class="btn primary"
        :disabled="loading || !stats || exporting"
        @click="handleExportXlsx"
      >
        {{ exporting ? $t('statistics.exporting') : $t('statistics.exportXlsx') }}
      </button>
    </div>

    <div v-if="loading" class="stats-state-card">
      {{ $t('common.loading') }}
    </div>

    <div v-else-if="hidden" class="stats-state-card">
      {{ $t('contest.statistics.hidden') }}
    </div>

    <p v-else-if="errorMessage" class="card stats-error-card" role="alert">
      {{ errorMessage }}
    </p>

    <div
      v-else-if="sourceMode === 'batch' && !selectedBatchId"
      class="stats-state-card"
    >
      {{ $t('contest.statistics.noBatchRun') }}
    </div>

    <template v-else-if="stats">
      <div class="stats-kpi-grid">
        <div class="card stats-kpi-card">
          <div class="stats-kpi-label">
            {{ $t('contest.statistics.contestants') }}
          </div>
          <div class="stats-kpi-value">{{ stats.summary.contestantCount }}</div>
          <div class="stats-kpi-sub">
            {{ $t('contest.statistics.nonZeroCount') }}
            {{ stats.summary.nonZeroCount }}
          </div>
        </div>
        <div class="card stats-kpi-card">
          <div class="stats-kpi-label">
            {{ $t('contest.statistics.averageScore') }}
          </div>
          <div class="stats-kpi-value">
            {{ stats.summary.averageScore.toFixed(1) }}
          </div>
          <div class="stats-kpi-sub">
            σ = {{ stats.summary.stdDev.toFixed(1) }}
          </div>
        </div>
        <div class="card stats-kpi-card">
          <div class="stats-kpi-label">
            {{ $t('statistics.medianScore') }}
          </div>
          <div class="stats-kpi-value">
            {{ formatScore(stats.summary.medianScore) }}
          </div>
          <div class="stats-kpi-sub">
            P25 {{ formatScore(stats.summary.p25) }} · P75
            {{ formatScore(stats.summary.p75) }}
          </div>
        </div>
        <div class="card stats-kpi-card">
          <div class="stats-kpi-label">
            {{ $t('contest.statistics.highestAndP90') }}
          </div>
          <div class="stats-kpi-value">
            {{ formatScore(stats.summary.highestScore) }}
          </div>
          <div class="stats-kpi-sub">
            P90 {{ formatScore(stats.summary.p90) }}
          </div>
        </div>
        <div class="card stats-kpi-card">
          <div class="stats-kpi-label">
            {{ $t('contest.statistics.fullScoreCount') }}
          </div>
          <div class="stats-kpi-value">{{ stats.summary.fullScoreCount }}</div>
          <div class="stats-kpi-sub">
            {{ $t('statistics.maxScore') }}
            {{ formatScore(stats.summary.maxTotalScore) }}
          </div>
        </div>
        <div class="card stats-kpi-card">
          <div class="stats-kpi-label">
            {{ $t('contest.statistics.lowestScore') }}
          </div>
          <div class="stats-kpi-value">
            {{ formatScore(stats.summary.lowestScore) }}
          </div>
          <div class="stats-kpi-sub">
            {{ $t('contest.problemCount', { n: stats.summary.problemCount }) }}
          </div>
        </div>
      </div>

      <section v-if="stats.problems.length > 0" class="card stats-section">
        <div class="stats-section-header">
          <h2>{{ $t('contest.statistics.perProblem') }}</h2>
        </div>
        <EChartBox
          :option="problemChartOption"
          height="280px"
          :aria-label="$t('contest.statistics.perProblem')"
        />
        <div class="stats-table-wrap">
          <table class="stats-table">
            <thead>
              <tr>
                <th>{{ $t('contest.problemLabel') }}</th>
                <th class="num">{{ $t('statistics.maxScore') }}</th>
                <th class="num">{{ $t('contest.statistics.submitted') }}</th>
                <th class="num">{{ $t('contest.statistics.solved') }}</th>
                <th class="num">{{ $t('contest.statistics.solveRate') }}</th>
                <th class="num">{{ $t('statistics.averageScore') }}</th>
                <th class="num">{{ $t('statistics.median') }}</th>
                <th class="num">{{ $t('statistics.max') }}</th>
                <th class="num">{{ $t('statistics.min') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="p in stats.problems" :key="p.label">
                <td>
                  <button
                    type="button"
                    class="link-btn"
                    @click="prefixTarget = p.label"
                  >
                    {{ p.label }}
                  </button>
                  <span v-if="p.problemSlug" class="muted slug-note">
                    {{ p.problemSlug }}
                  </span>
                </td>
                <td class="num">{{ formatScore(p.maxScore) }}</td>
                <td class="num">{{ p.submittedCount }}</td>
                <td class="num">{{ p.solvedCount }}</td>
                <td class="num">{{ formatPercent(p.solveRate) }}</td>
                <td class="num">{{ p.averageScore.toFixed(1) }}</td>
                <td class="num">{{ formatScore(p.medianScore) }}</td>
                <td class="num">{{ formatScore(p.highestScore) }}</td>
                <td class="num">{{ formatScore(p.lowestScore) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section class="card stats-section">
        <div class="stats-section-header">
          <h2>{{ $t('contest.statistics.prefixSuffixTitle') }}</h2>
          <div class="prefix-controls">
            <select
              v-model="prefixTarget"
              :aria-label="$t('contest.statistics.targetScope')"
            >
              <option value="TOTAL">
                {{ $t('contest.statistics.totalScoreScope') }}
              </option>
              <option
                v-for="p in stats.problems"
                :key="p.label"
                :value="p.label"
              >
                {{ $t('contest.problemLabel') }} {{ p.label }}
              </option>
            </select>
            <div class="stats-segmented" role="group">
              <button
                type="button"
                class="stats-seg-btn"
                :class="{ active: prefixGranularity === 'buckets' }"
                @click="prefixGranularity = 'buckets'"
              >
                {{ $t('contest.statistics.byBucket') }}
              </button>
              <button
                type="button"
                class="stats-seg-btn"
                :class="{ active: prefixGranularity === 'exact' }"
                @click="prefixGranularity = 'exact'"
              >
                {{ $t('contest.statistics.byExactScore') }}
              </button>
            </div>
          </div>
        </div>

        <EChartBox
          v-if="selectedPrefixRows.length > 0"
          :option="prefixSuffixChartOption"
          height="290px"
          :aria-label="$t('contest.statistics.prefixSuffixTitle')"
        />

        <div v-if="selectedPrefixRows.length > 0" class="stats-table-wrap">
          <table class="stats-table">
            <thead>
              <tr>
                <th>{{ $t('statistics.scoreOrBucket') }}</th>
                <th class="num">{{ $t('statistics.count') }}</th>
                <th class="num">{{ $t('statistics.share') }}</th>
                <th class="num">{{ $t('contest.statistics.prefixLabel') }}</th>
                <th class="num">{{ $t('contest.statistics.suffixLabel') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in selectedPrefixRows" :key="row.key">
                <td>{{ row.label }}</td>
                <td class="num">{{ row.count }}</td>
                <td class="num">{{ formatPercent(row.percent) }}</td>
                <td class="num">
                  {{ row.prefixCount }} ({{ formatPercent(row.prefixPercent) }})
                </td>
                <td class="num">
                  {{ row.suffixCount }} ({{ formatPercent(row.suffixPercent) }})
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-else class="stats-state-card">{{ $t('statistics.noData') }}</p>
      </section>

      <section class="card stats-section">
        <div class="stats-section-header">
          <h2>{{ $t('contest.statistics.contestantBreakdown') }}</h2>
          <input
            v-model="contestantSearch"
            type="search"
            class="contestant-search"
            :placeholder="$t('contest.statistics.searchContestant')"
            :aria-label="$t('contest.statistics.searchContestant')"
          />
        </div>

        <div v-if="sortedContestants.length > 0" class="stats-table-wrap">
          <table class="stats-table">
            <thead>
              <tr>
                <th class="num">
                  <button
                    type="button"
                    class="sort-btn"
                    @click="toggleSort('rank')"
                  >
                    #
                    <span v-if="sortKey === 'rank'">{{
                      sortDir === 'asc' ? '↑' : '↓'
                    }}</span>
                  </button>
                </th>
                <th>{{ $t('contest.statistics.contestant') }}</th>
                <th class="num">
                  <button
                    type="button"
                    class="sort-btn"
                    @click="toggleSort('totalScore')"
                  >
                    {{ $t('contest.statistics.totalScoreScope') }}
                    <span v-if="sortKey === 'totalScore'">{{
                      sortDir === 'asc' ? '↑' : '↓'
                    }}</span>
                  </button>
                </th>
                <th class="num">
                  <button
                    type="button"
                    class="sort-btn"
                    @click="toggleSort('solvedCount')"
                  >
                    {{ $t('contest.statistics.solved') }}
                    <span v-if="sortKey === 'solvedCount'">{{
                      sortDir === 'asc' ? '↑' : '↓'
                    }}</span>
                  </button>
                </th>
                <th
                  v-for="p in stats.problems"
                  :key="p.label"
                  class="num"
                >
                  <button
                    type="button"
                    class="sort-btn"
                    @click="toggleSort(p.label)"
                  >
                    {{ p.label }}
                    <span v-if="sortKey === p.label">{{
                      sortDir === 'asc' ? '↑' : '↓'
                    }}</span>
                  </button>
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="row in sortedContestants"
                :key="row.contestantKey"
              >
                <td class="num">{{ row.rank }}</td>
                <td>
                  <strong>{{ row.displayName }}</strong>
                </td>
                <td class="num total-cell">
                  {{ formatScore(row.totalScore) }}
                </td>
                <td class="num">{{ row.solvedCount }}</td>
                <td
                  v-for="p in stats.problems"
                  :key="p.label"
                  class="num score-cell"
                  :class="cellToneClass(row, p.label)"
                >
                  <template v-if="cellForProblem(row, p.label)">
                    <span v-if="cellForProblem(row, p.label)?.frozen">❄</span>
                    <span v-else>{{
                      formatScore(cellForProblem(row, p.label)!.score)
                    }}</span>
                  </template>
                  <span v-else class="muted">—</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-else class="stats-state-card">{{ $t('statistics.noData') }}</p>
      </section>

      <section v-if="stats.languages.length > 0" class="card stats-section">
        <div class="stats-section-header">
          <h2>{{ $t('problem.statistics.languageDistribution') }}</h2>
        </div>
        <EChartBox
          :option="languageChartOption"
          height="260px"
          :aria-label="$t('problem.statistics.languageDistribution')"
        />
        <div class="stats-table-wrap">
          <table class="stats-table">
            <thead>
              <tr>
                <th>{{ $t('statistics.language') }}</th>
                <th class="num">{{ $t('problem.statistics.submissions') }}</th>
                <th class="num">{{ $t('problem.statistics.accepted') }}</th>
                <th class="num">{{ $t('problem.stats.acceptanceRate') }}</th>
                <th class="num">{{ $t('statistics.averageScore') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="lang in stats.languages" :key="lang.language">
                <td>{{ languageDisplayName(lang.language) }}</td>
                <td class="num">{{ lang.submissionCount }}</td>
                <td class="num">{{ lang.acceptedCount }}</td>
                <td class="num">
                  {{
                    formatRatio(
                      lang.submissionCount > 0
                        ? lang.acceptedCount / lang.submissionCount
                        : 0,
                    )
                  }}
                </td>
                <td class="num">{{ lang.averageScore.toFixed(1) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </template>
  </section>
</template>

<style scoped>
.contest-stats {
  display: grid;
  gap: 1rem;
  min-width: 0;
}

.contest-stats-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
}

.contest-stats-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.65rem;
}

.batch-select-wrap select,
.prefix-controls select,
.contestant-search {
  min-height: 2.1rem;
  padding: 0.35rem 0.65rem;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface);
  color: var(--text);
  font-size: 0.88rem;
  max-width: 100%;
}

.stats-segmented {
  display: inline-flex;
  border: 1px solid var(--border);
  border-radius: 8px;
  overflow: hidden;
  background: var(--surface-2, var(--surface));
}

.stats-seg-btn {
  border: 0;
  background: transparent;
  color: var(--muted);
  padding: 0.35rem 0.75rem;
  font-size: 0.84rem;
  cursor: pointer;
}

.stats-seg-btn.active {
  background: var(--primary);
  color: #fff;
  font-weight: 600;
}

.stats-state-card {
  padding: 1.5rem;
  color: var(--muted);
  text-align: center;
}

.stats-error-card {
  padding: 1.25rem;
  color: var(--danger, #c33);
}

.stats-kpi-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(165px, 1fr));
  gap: 0.75rem;
}

.stats-kpi-card {
  padding: 0.85rem 1rem;
  display: grid;
  gap: 0.2rem;
}

.stats-kpi-label {
  font-size: 0.8rem;
  color: var(--muted);
}

.stats-kpi-value {
  font-size: 1.4rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.stats-kpi-sub {
  font-size: 0.78rem;
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}

.stats-section {
  padding: 1rem;
  display: grid;
  gap: 0.85rem;
  min-width: 0;
}

.stats-section-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.6rem;
}

.stats-section-header h2 {
  margin: 0;
  font-size: 1.02rem;
}

.prefix-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
}

.stats-table-wrap {
  overflow-x: auto;
}

.stats-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.86rem;
}

.stats-table th,
.stats-table td {
  padding: 0.45rem 0.6rem;
  border-bottom: 1px solid var(--border);
  text-align: left;
  white-space: nowrap;
}

.stats-table th {
  color: var(--muted);
  font-weight: 600;
}

.stats-table th.num,
.stats-table td.num {
  text-align: right;
  font-variant-numeric: tabular-nums;
}

.total-cell {
  font-weight: 700;
}

.cell-full {
  color: #16a34a;
  font-weight: 600;
}

.cell-partial {
  color: #d97706;
}

.cell-zero {
  color: var(--muted);
}

.link-btn,
.sort-btn {
  border: 0;
  background: transparent;
  padding: 0;
  font: inherit;
  cursor: pointer;
}

.link-btn {
  color: var(--primary);
  font-weight: 700;
}

.link-btn:hover {
  text-decoration: underline;
}

.sort-btn {
  color: inherit;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
}

.slug-note {
  margin-left: 0.4rem;
  font-size: 0.78rem;
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
}
</style>
