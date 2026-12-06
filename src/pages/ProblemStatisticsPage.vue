<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { problemApi } from '../features/problem/api'
import { buildProblemStatisticsSheets } from '../features/problem/problem-statistics-export'
import { languageDisplayName } from '../features/problem/problem-languages'
import { selectContent } from '../features/problem/statement'
import type { ProblemDetail, ProblemStatistics } from '../features/problem/types'
import { getApiErrorMessage } from '../shared/api/http'
import EChartBox from '../shared/components/EChartBox.vue'
import VerdictBadge from '../shared/components/VerdictBadge.vue'
import { useWorkspace } from '../shared/domain/useWorkspace'
import { triggerXlsxDownload } from '../shared/export/xlsx'
import { formatScore } from '../shared/format/score'
import { useLocale } from '../shared/i18n/useLocale'
import { usePageTitle } from '../shared/navigation/usePageTitle'
import { notify } from '../shared/notifications/notifications'

const route = useRoute()
const { t } = useI18n()
const { locale } = useLocale()
const { workspacePath } = useWorkspace()

const slug = computed(() => String(route.params.slug ?? ''))
const stats = ref<ProblemStatistics | null>(null)
const problem = ref<ProblemDetail | null>(null)
const loading = ref(true)
const exporting = ref(false)
const errorMessage = ref('')
const bucketMode = ref<'submission' | 'userBest'>('submission')

const problemTitle = computed(() => {
  if (!problem.value) return slug.value
  return (
    selectContent(problem.value.currentRevision?.branches ?? [], locale.value)
      ?.title || slug.value
  )
})

usePageTitle(
  () => `${problemTitle.value} - ${t('problem.statistics.title')}`,
)

const VERDICT_COLORS: Record<string, string> = {
  accepted: '#16a34a',
  wrong_answer: '#dc2626',
  time_limit_exceeded: '#d97706',
  memory_limit_exceeded: '#7c3aed',
  output_limit_exceeded: '#a855f7',
  runtime_error: '#ea580c',
  compile_error: '#64748b',
  system_error: '#b91c1c',
  uke: '#b91c1c',
  skipped: '#94a3b8',
}

function verdictDisplayLabel(code: string): string {
  const key = `verdict.${code}`
  const translated = t(key)
  return translated === key ? code : translated
}

function formatPercent(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0.0%'
  return `${value.toFixed(1)}%`
}

function formatPct(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0.0%'
  return `${(value * 100).toFixed(1)}%`
}

async function loadStatistics() {
  loading.value = true
  errorMessage.value = ''
  try {
    const [statsRes, detailRes] = await Promise.allSettled([
      problemApi.statistics(slug.value),
      problemApi.detail(slug.value),
    ])
    if (statsRes.status === 'fulfilled') {
      stats.value = statsRes.value
    } else {
      stats.value = null
      errorMessage.value = getApiErrorMessage(statsRes.reason)
    }
    problem.value = detailRes.status === 'fulfilled' ? detailRes.value : null
  } finally {
    loading.value = false
  }
}

async function handleExportXlsx() {
  if (!stats.value || exporting.value) return
  exporting.value = true
  try {
    const sheets = buildProblemStatisticsSheets(stats.value, problemTitle.value)
    await triggerXlsxDownload(`${slug.value}-statistics.xlsx`, sheets)
    notify(t('statistics.exportSuccess'), 'success')
  } catch (err) {
    notify(getApiErrorMessage(err), 'error')
  } finally {
    exporting.value = false
  }
}

const bucketRows = computed(() => {
  const s = stats.value
  if (!s) return []
  const total =
    bucketMode.value === 'submission'
      ? s.summary.submissionCount
      : s.summary.attemptedUsers
  let prefix = 0
  return s.scoreBuckets.map((bucket) => {
    const count =
      bucketMode.value === 'submission'
        ? bucket.submissionCount
        : bucket.userBestCount
    const suffix = Math.max(0, total - prefix)
    prefix += count
    const share = total > 0 ? count / total : 0
    const prefixPercent = total > 0 ? prefix / total : 0
    const suffixPercent = total > 0 ? suffix / total : 0
    return {
      ...bucket,
      count,
      share,
      prefixCount: prefix,
      prefixPercent,
      suffixCount: suffix,
      suffixPercent,
    }
  })
})

const exactScoreRows = computed(() => {
  const s = stats.value
  if (!s) return []
  const total =
    bucketMode.value === 'submission'
      ? s.summary.submissionCount
      : s.summary.attemptedUsers
  let prefix = 0
  return s.exactScores.map((item) => {
    const count =
      bucketMode.value === 'submission'
        ? item.submissionCount
        : item.userBestCount
    const suffix = Math.max(0, total - prefix)
    prefix += count
    return {
      score: item.score,
      count,
      share: total > 0 ? count / total : 0,
      prefixCount: prefix,
      prefixPercent: total > 0 ? prefix / total : 0,
      suffixCount: suffix,
      suffixPercent: total > 0 ? suffix / total : 0,
    }
  })
})

const bucketChartOption = computed<Record<string, unknown>>(() => {
  const rows = bucketRows.value
  const seriesLabel =
    bucketMode.value === 'submission'
      ? t('problem.statistics.submissionCount')
      : t('problem.statistics.userBestCount')
  return {
    tooltip: { trigger: 'axis' },
    legend: {
      top: 0,
      type: 'scroll',
      data: [seriesLabel, t('statistics.cumulativePercent')],
    },
    grid: { top: 52, left: 48, right: 56, bottom: 48 },
    xAxis: {
      type: 'category',
      data: rows.map((r) => r.label),
      axisLabel: { interval: 0, rotate: 25 },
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
        name: seriesLabel,
        type: 'bar',
        data: rows.map((r) => r.count),
        itemStyle: { color: '#3b82f6', borderRadius: [4, 4, 0, 0] },
      },
      {
        name: t('statistics.cumulativePercent'),
        type: 'line',
        yAxisIndex: 1,
        smooth: false,
        data: rows.map((r) => Number((r.prefixPercent * 100).toFixed(1))),
        itemStyle: { color: '#f59e0b' },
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
    grid: { top: 50, left: 48, right: 20, bottom: 42 },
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

const verdictChartOption = computed<Record<string, unknown>>(() => {
  const items = stats.value?.verdicts ?? []
  return {
    tooltip: { trigger: 'item', formatter: '{b}: {c} ({d}%)' },
    legend: {
      bottom: 0,
      type: 'scroll',
    },
    series: [
      {
        type: 'pie',
        radius: ['42%', '70%'],
        center: ['50%', '44%'],
        itemStyle: { borderRadius: 4 },
        label: { show: false },
        data: items.map((v) => ({
          name: verdictDisplayLabel(v.verdictCode),
          value: v.count,
          itemStyle: { color: VERDICT_COLORS[v.verdictCode] ?? '#64748b' },
        })),
      },
    ],
  }
})

watch(slug, () => {
  void loadStatistics()
})

onMounted(() => {
  void loadStatistics()
})
</script>

<template>
  <section class="page problem-stats-page">
    <div class="stats-page-header">
      <div>
        <RouterLink class="back-link" :to="workspacePath(`/problems/${slug}`)">
          ← {{ $t('problem.detail') }}
        </RouterLink>
        <h1 class="stats-page-title">
          {{ problemTitle }} · {{ $t('problem.statistics.title') }}
        </h1>
      </div>
      <div class="stats-page-actions">
        <RouterLink
          class="btn"
          :to="workspacePath(`/problems/${slug}/submissions`)"
        >
          {{ $t('problem.submissions') }}
        </RouterLink>
        <button
          type="button"
          class="btn primary"
          :disabled="loading || !stats || exporting"
          @click="handleExportXlsx"
        >
          {{
            exporting ? $t('statistics.exporting') : $t('statistics.exportXlsx')
          }}
        </button>
      </div>
    </div>

    <div v-if="loading" class="card stats-state-card">
      {{ $t('common.loading') }}
    </div>

    <p v-else-if="errorMessage" class="card stats-error-card" role="alert">
      {{ errorMessage }}
    </p>

    <template v-else-if="stats">
      <div class="stats-kpi-grid">
        <div class="card stats-kpi-card">
          <div class="stats-kpi-label">
            {{ $t('problem.statistics.submissions') }}
          </div>
          <div class="stats-kpi-value">{{ stats.summary.submissionCount }}</div>
          <div class="stats-kpi-sub">
            {{ $t('problem.statistics.accepted') }}
            {{ stats.summary.acceptedCount }}
          </div>
        </div>
        <div class="card stats-kpi-card">
          <div class="stats-kpi-label">
            {{ $t('problem.stats.acceptanceRate') }}
          </div>
          <div class="stats-kpi-value">
            {{ formatPercent(stats.summary.acceptanceRate) }}
          </div>
          <div class="stats-kpi-sub">
            {{ $t('problem.statistics.userSolveRate') }}
            {{ formatPercent(stats.summary.userSolveRate) }}
          </div>
        </div>
        <div class="card stats-kpi-card">
          <div class="stats-kpi-label">
            {{ $t('problem.statistics.attemptedUsers') }}
          </div>
          <div class="stats-kpi-value">{{ stats.summary.attemptedUsers }}</div>
          <div class="stats-kpi-sub">
            {{ $t('problem.statistics.solvedUsers') }}
            {{ stats.summary.solvedUsers }}
          </div>
        </div>
        <div class="card stats-kpi-card">
          <div class="stats-kpi-label">
            {{ $t('statistics.averageScore') }}
          </div>
          <div class="stats-kpi-value">
            {{ stats.summary.averageScore.toFixed(1) }}
          </div>
          <div class="stats-kpi-sub">
            {{ $t('statistics.maxScore') }}
            {{ formatScore(stats.summary.maxPossibleScore) }}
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
            {{ $t('problem.statistics.runtimeMedian') }}
            {{
              stats.acceptedRuntime.count > 0
                ? `${Math.round(stats.acceptedRuntime.median)} ms`
                : '—'
            }}
          </div>
        </div>
        <div class="card stats-kpi-card">
          <div class="stats-kpi-label">
            {{ $t('problem.statistics.memoryMedian') }}
          </div>
          <div class="stats-kpi-value">
            {{
              stats.acceptedMemory.count > 0
                ? `${Math.round(stats.acceptedMemory.median)} KB`
                : '—'
            }}
          </div>
          <div class="stats-kpi-sub">
            P90
            {{
              stats.acceptedRuntime.count > 0
                ? `${Math.round(stats.acceptedRuntime.p90)} ms`
                : '—'
            }}
          </div>
        </div>
      </div>

      <div
        v-if="stats.summary.submissionCount === 0"
        class="card stats-state-card"
      >
        {{ $t('statistics.noData') }}
      </div>

      <template v-else>
        <section class="card stats-section">
          <div class="stats-section-header">
            <h2>{{ $t('problem.statistics.scoreDistribution') }}</h2>
            <div class="stats-segmented" role="group">
              <button
                type="button"
                class="stats-seg-btn"
                :class="{ active: bucketMode === 'submission' }"
                @click="bucketMode = 'submission'"
              >
                {{ $t('problem.statistics.bySubmission') }}
              </button>
              <button
                type="button"
                class="stats-seg-btn"
                :class="{ active: bucketMode === 'userBest' }"
                @click="bucketMode = 'userBest'"
              >
                {{ $t('problem.statistics.byUserBest') }}
              </button>
            </div>
          </div>

          <EChartBox
            :option="bucketChartOption"
            height="310px"
            :aria-label="$t('problem.statistics.scoreDistribution')"
          />

          <div class="stats-table-wrap">
            <table class="stats-table">
              <thead>
                <tr>
                  <th>{{ $t('statistics.bucket') }}</th>
                  <th class="num">{{ $t('statistics.count') }}</th>
                  <th class="num">{{ $t('statistics.share') }}</th>
                  <th class="num">{{ $t('statistics.prefixSum') }}</th>
                  <th class="num">{{ $t('statistics.suffixSum') }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="row in bucketRows" :key="row.key">
                  <td>{{ row.label }}</td>
                  <td class="num">{{ row.count }}</td>
                  <td class="num">{{ formatPct(row.share) }}</td>
                  <td class="num">
                    {{ row.prefixCount }} ({{ formatPct(row.prefixPercent) }})
                  </td>
                  <td class="num">
                    {{ row.suffixCount }} ({{ formatPct(row.suffixPercent) }})
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <div class="stats-two-col">
          <section class="card stats-section">
            <div class="stats-section-header">
              <h2>{{ $t('problem.statistics.languageDistribution') }}</h2>
            </div>
            <EChartBox
              :option="languageChartOption"
              height="270px"
              :aria-label="$t('problem.statistics.languageDistribution')"
            />
            <div class="stats-table-wrap">
              <table class="stats-table">
                <thead>
                  <tr>
                    <th>{{ $t('statistics.language') }}</th>
                    <th class="num">
                      {{ $t('problem.statistics.submissions') }}
                    </th>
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
                        formatPct(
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

          <section class="card stats-section">
            <div class="stats-section-header">
              <h2>{{ $t('problem.statistics.verdictDistribution') }}</h2>
            </div>
            <EChartBox
              :option="verdictChartOption"
              height="270px"
              :aria-label="$t('problem.statistics.verdictDistribution')"
            />
            <div class="stats-table-wrap">
              <table class="stats-table">
                <thead>
                  <tr>
                    <th>{{ $t('statistics.verdict') }}</th>
                    <th class="num">{{ $t('statistics.count') }}</th>
                    <th class="num">{{ $t('statistics.share') }}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="item in stats.verdicts" :key="item.verdictCode">
                    <td>
                      <VerdictBadge :verdict-code="item.verdictCode" size="sm" />
                    </td>
                    <td class="num">{{ item.count }}</td>
                    <td class="num">
                      {{
                        formatPct(
                          stats.summary.submissionCount > 0
                            ? item.count / stats.summary.submissionCount
                            : 0,
                        )
                      }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
        </div>

        <section v-if="exactScoreRows.length > 0" class="card stats-section">
          <div class="stats-section-header">
            <h2>{{ $t('problem.statistics.exactScores') }}</h2>
          </div>
          <div class="stats-table-wrap">
            <table class="stats-table">
              <thead>
                <tr>
                  <th class="num">{{ $t('statistics.score') }}</th>
                  <th class="num">{{ $t('statistics.count') }}</th>
                  <th class="num">{{ $t('statistics.share') }}</th>
                  <th class="num">{{ $t('statistics.prefixSum') }}</th>
                  <th class="num">{{ $t('statistics.suffixSum') }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="row in exactScoreRows" :key="row.score">
                  <td class="num">{{ formatScore(row.score) }}</td>
                  <td class="num">{{ row.count }}</td>
                  <td class="num">{{ formatPct(row.share) }}</td>
                  <td class="num">
                    {{ row.prefixCount }} ({{ formatPct(row.prefixPercent) }})
                  </td>
                  <td class="num">
                    {{ row.suffixCount }} ({{ formatPct(row.suffixPercent) }})
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section
          v-if="stats.acceptedRuntime.count > 0 || stats.acceptedMemory.count > 0"
          class="card stats-section"
        >
          <div class="stats-section-header">
            <h2>{{ $t('problem.statistics.resourceSummary') }}</h2>
          </div>
          <div class="stats-table-wrap">
            <table class="stats-table">
              <thead>
                <tr>
                  <th>{{ $t('statistics.metric') }}</th>
                  <th class="num">{{ $t('statistics.count') }}</th>
                  <th class="num">{{ $t('statistics.min') }}</th>
                  <th class="num">{{ $t('statistics.median') }}</th>
                  <th class="num">P90</th>
                  <th class="num">{{ $t('statistics.max') }}</th>
                  <th class="num">{{ $t('statistics.average') }}</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>{{ $t('problem.statistics.runtimeMs') }}</td>
                  <td class="num">{{ stats.acceptedRuntime.count }}</td>
                  <td class="num">{{ Math.round(stats.acceptedRuntime.min) }}</td>
                  <td class="num">
                    {{ Math.round(stats.acceptedRuntime.median) }}
                  </td>
                  <td class="num">{{ Math.round(stats.acceptedRuntime.p90) }}</td>
                  <td class="num">{{ Math.round(stats.acceptedRuntime.max) }}</td>
                  <td class="num">
                    {{ stats.acceptedRuntime.average.toFixed(1) }}
                  </td>
                </tr>
                <tr>
                  <td>{{ $t('problem.statistics.memoryKb') }}</td>
                  <td class="num">{{ stats.acceptedMemory.count }}</td>
                  <td class="num">{{ Math.round(stats.acceptedMemory.min) }}</td>
                  <td class="num">
                    {{ Math.round(stats.acceptedMemory.median) }}
                  </td>
                  <td class="num">{{ Math.round(stats.acceptedMemory.p90) }}</td>
                  <td class="num">{{ Math.round(stats.acceptedMemory.max) }}</td>
                  <td class="num">
                    {{ stats.acceptedMemory.average.toFixed(1) }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </template>
    </template>
  </section>
</template>

<style scoped>
.problem-stats-page {
  display: grid;
  gap: 1rem;
}

.stats-page-header {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: flex-end;
  gap: 0.75rem 1rem;
}

.stats-page-title {
  margin: 0.25rem 0 0;
  font-size: 1.4rem;
}

.stats-page-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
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
  grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
  gap: 0.75rem;
}

.stats-kpi-card {
  padding: 0.9rem 1rem;
  display: grid;
  gap: 0.25rem;
}

.stats-kpi-label {
  font-size: 0.8rem;
  color: var(--muted);
}

.stats-kpi-value {
  font-size: 1.45rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.stats-kpi-sub {
  font-size: 0.8rem;
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}

.stats-two-col {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 1rem;
}

@media (max-width: 900px) {
  .stats-two-col {
    grid-template-columns: 1fr;
  }
}

.stats-section {
  padding: 1rem;
  display: grid;
  gap: 0.9rem;
  min-width: 0;
}

.stats-section-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
}

.stats-section-header h2 {
  margin: 0;
  font-size: 1.05rem;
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

.stats-table-wrap {
  overflow-x: auto;
}

.stats-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.88rem;
}

.stats-table th,
.stats-table td {
  padding: 0.48rem 0.65rem;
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
</style>
