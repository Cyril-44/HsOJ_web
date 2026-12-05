<script setup lang="ts">
import { computed, defineAsyncComponent, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { contestApi } from '../features/contest/api'
import { contestProblemPath } from '../features/contest/rules'
import type { ContestRules } from '../features/contest/types'
import ContestSchedule from '../features/contest/components/ContestSchedule.vue'
import ContestSubmissions from '../features/contest/components/ContestSubmissions.vue'
import ContestScoreboard from '../features/contest/components/ContestScoreboard.vue'
import ContestBatchTests from '../features/contest/components/ContestBatchTests.vue'
const ContestStatistics = defineAsyncComponent(
  () => import('../features/contest/components/ContestStatistics.vue'),
)
import MarkdownRenderer from '../shared/components/MarkdownRenderer.vue'
import ReasonAction from '../shared/components/ReasonAction.vue'
import { useWorkspace } from '../shared/domain/useWorkspace'
import { useAuthStore } from '../features/auth/stores/auth'
import { usePageTitle } from '../shared/navigation/usePageTitle'
import { getApiErrorMessage } from '../shared/api/http'
import { useNotificationMessage } from '../shared/notifications/notifications'

const route = useRoute(),
  router = useRouter(),
  auth = useAuthStore()
const { t } = useI18n()
const { workspacePath } = useWorkspace()
const id = computed<string>(() =>
  typeof route.params.contestId === 'string' ? route.params.contestId : '',
)
const contest = ref<ContestRules | null>(null)
const loading = ref(true),
  acting = ref(false),
  now = ref(Date.now())
const error = useNotificationMessage('error')
const success = useNotificationMessage('success')
usePageTitle(() => contest.value?.name)
const manager = computed(() => contest.value?.permissions?.manage === true)
const state = computed(() =>
  !contest.value || now.value < Date.parse(contest.value.startsAt)
    ? 'upcoming'
    : now.value >= Date.parse(contest.value.endsAt)
      ? 'ended'
      : 'running',
)
function problemLink(item: ContestRules['problems'][number]) {
  return state.value === 'ended'
    ? `/problems/${encodeURIComponent(item.problemSlug)}`
    : workspacePath(contestProblemPath(contest.value!.id, item.label))
}
const submissionProblemLinks = computed(() =>
  contest.value
    ? Object.fromEntries(
        contest.value.problems.map((item) => [
          item.problemSlug,
          problemLink(item),
        ]),
      )
    : {},
)
const tabs = computed(() => [
  'intro',
  'problems',
  'submissions',
  ...(manager.value || contest.value?.permissions?.scoreboard
    ? ['scoreboard']
    : []),
  ...(contest.value?.permissions?.batchTest ? ['batch'] : []),
  ...(manager.value ||
  contest.value?.permissions?.scoreboard ||
  contest.value?.permissions?.batchTest
    ? ['statistics']
    : []),
])
const activeTab = computed(() =>
  route.meta.contestStatisticsOnly && tabs.value.includes('statistics')
    ? 'statistics'
    : route.meta.contestScoreboardOnly && tabs.value.includes('scoreboard')
      ? 'scoreboard'
      : tabs.value.includes(String(route.query.tab))
        ? String(route.query.tab)
        : 'intro',
)
const statisticsBatchId = computed(() =>
  typeof route.query.batchId === 'string' ? route.query.batchId : '',
)
function selectTab(tab: string) {
  const restQuery = { ...route.query }
  delete restQuery.batchId
  if (tab === 'scoreboard') {
    void router.replace(workspacePath(`/contests/${id.value}/scoreboard`))
  } else if (tab === 'statistics') {
    void router.replace({
      path: workspacePath(`/contests/${id.value}/statistics`),
      query: statisticsBatchId.value
        ? { batchId: statisticsBatchId.value }
        : {},
    })
  } else if (
    route.meta.contestScoreboardOnly ||
    route.meta.contestStatisticsOnly
  ) {
    void router.replace({
      path: workspacePath(`/contests/${id.value}`),
      query: { ...restQuery, tab },
    })
  } else {
    void router.replace({ query: { ...restQuery, tab } })
  }
}
function openBatchStatistics(batchId: string) {
  void router.replace({
    path: workspacePath(`/contests/${id.value}/statistics`),
    query: batchId ? { batchId } : {},
  })
}
function updateStatisticsBatchId(batchId: string) {
  if (!route.meta.contestStatisticsOnly) return
  void router.replace({
    path: workspacePath(`/contests/${id.value}/statistics`),
    query: batchId ? { batchId } : {},
  })
}
function onTabKey(event: KeyboardEvent) {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
  event.preventDefault()
  const values = tabs.value,
    index = values.indexOf(activeTab.value)
  const next =
    event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? values.length - 1
        : (index + (event.key === 'ArrowRight' ? 1 : -1) + values.length) %
          values.length
  selectTab(values[next]!)
  document.getElementById(`contest-tab-${values[next]}`)?.focus()
}
let generation = 0
async function load(resource = id.value) {
  const run = ++generation
  if (!resource) {
    contest.value = null
    loading.value = false
    return
  }
  try {
    const value = await contestApi.detail(resource)
    if (run === generation && resource === id.value) contest.value = value
  } catch (cause) {
    if (run === generation && resource === id.value)
      error.value = getApiErrorMessage(cause)
  } finally {
    if (run === generation) loading.value = false
  }
}
async function register(withdrawn = false) {
  acting.value = true
  try {
    await contestApi.register(id.value, {
      withdrawn,
      reason: t(
        withdrawn ? 'contest.reasons.withdraw' : 'contest.reasons.register',
      ),
    })
    success.value = t(withdrawn ? 'contest.withdrawn' : 'contest.registered')
    await load()
  } catch (cause) {
    error.value = getApiErrorMessage(cause)
  } finally {
    acting.value = false
  }
}
async function retract(reason: string) {
  try {
    await contestApi.retract(id.value, reason)
    success.value = t('contest.retracted')
    await router.push(workspacePath('/contests'))
  } catch (cause) {
    error.value = getApiErrorMessage(cause)
  }
}
let clock = 0
onMounted(() => {
  void load()
  clock = window.setInterval(() => {
    const previous = state.value
    now.value = Date.now()
    if (contest.value && previous !== state.value) void load()
  }, 1000)
})
onUnmounted(() => {
  window.clearInterval(clock)
  generation++
})
watch(id, (resource) => {
  if (resource) {
    contest.value = null
    loading.value = true
  }
  void load(resource)
})
</script>

<template>
  <section class="page contest-detail">
    <RouterLink class="back-link" :to="workspacePath('/contests')">
      ← {{ $t('contest.list') }}
    </RouterLink>
    <template v-if="loading" />
    <template v-else-if="contest">
      <header class="contest-header">
        <div class="contest-header-main">
          <h1>{{ contest.name }}</h1>
          <p class="muted">
            {{ $t(`contest.format.${contest.format}`) }} ·
            {{ $t(`contest.state.${state}`) }}
          </p>
        </div>
        <div class="contest-actions">
          <button
            v-if="!contest.permissions?.registered && state !== 'ended'"
            class="primary"
            :disabled="acting"
            @click="register()"
          >
            {{ $t('contest.register') }}
          </button>
          <button
            v-else-if="
              contest.permissions?.registered && !manager && state !== 'ended'
            "
            class="secondary"
            :disabled="acting"
            @click="register(true)"
          >
            {{ $t('contest.withdraw') }}
          </button>
          <RouterLink
            v-if="manager"
            class="management-button"
            :to="workspacePath(`/contests/${contest.id}/edit`)"
          >
            {{ $t('contest.edit') }}
          </RouterLink>
          <ReasonAction
            v-if="manager"
            :action-label="$t('contest.retract')"
            :auto-reason="$t('contest.reasons.retract')"
            button-class="management-button danger-action"
            @run="retract"
          />
        </div>
      </header>
      <ContestSchedule
        class="contest-header-schedule"
        :starts-at="contest.startsAt"
        :ends-at="contest.endsAt"
        :now="now"
      />
      <div class="card contest-workspace">
        <nav
          class="contest-tabs"
          role="tablist"
          :aria-label="$t('contest.title')"
          @keydown="onTabKey"
        >
          <button
            v-for="tab in tabs"
            :id="`contest-tab-${tab}`"
            :key="tab"
            type="button"
            role="tab"
            :aria-selected="activeTab === tab"
            :tabindex="activeTab === tab ? 0 : -1"
            aria-controls="contest-panel"
            :class="{ active: activeTab === tab }"
            @click="selectTab(tab)"
          >
            {{ $t(`contest.tabs.${tab}`) }}
          </button>
        </nav>
        <div
          id="contest-panel"
          class="contest-panel"
          role="tabpanel"
          :aria-labelledby="`contest-tab-${activeTab}`"
        >
          <template v-if="activeTab === 'intro'">
            <MarkdownRenderer
              v-if="contest.description"
              :source="contest.description"
            />
            <p v-else class="muted">
              {{ $t('contest.noDescription') }}
            </p>
            <dl class="contest-rules">
              <div>
                <dt>{{ $t('contest.scoreBasisLabel') }}</dt>
                <dd>{{ $t(`contest.scoreBasis.${contest.scoreBasis}`) }}</dd>
              </div>

              <div>
                <dt>{{ $t('contest.freezeMinutes') }}</dt>
                <dd>{{ contest.freezeMinutes ?? 0 }}</dd>
              </div>
              <div>
                <dt>{{ $t('contest.penaltyMinutes') }}</dt>
                <dd>
                  {{ contest.penaltyMinutes ?? 0 }} ·
                  {{
                    $t(
                      contest.penaltyMode === 'submission_lock'
                        ? 'contest.realPenalty'
                        : 'contest.fakePenalty',
                    )
                  }}
                </dd>
              </div>
            </dl>
            <p class="muted">
              {{
                $t(
                  contest.penaltyMode === 'submission_lock'
                    ? 'contest.realPenaltyHint'
                    : 'contest.fakePenaltyHint',
                )
              }}
            </p>
            <p v-if="contest.format === 'csp'" class="contest-notice">
              {{ $t('contest.resultsHidden') }}
            </p>
          </template>
          <template v-else-if="activeTab === 'problems'">
            <p
              v-if="state !== 'ended' && !contest.permissions?.readProblems"
              class="status-card"
            >
              {{ $t('contest.problemsUnavailable') }}
            </p>
            <div v-else class="contest-problem-list">
              <RouterLink
                v-for="item in contest.problems"
                :key="item.label"
                class="contest-problem-row"
                :to="problemLink(item)"
              >
                <strong class="mono">{{ item.label }}</strong><span>{{
                  item.problemSlug
                }}</span
                ><small>{{ item.points ?? 100 }} pts</small>
              </RouterLink>
            </div>
          </template>
          <ContestSubmissions
            v-else-if="activeTab === 'submissions'"
            :problem-links="submissionProblemLinks"
            :contest-id="contest.id"
          />
          <ContestScoreboard
            v-else-if="activeTab === 'scoreboard'"
            :contest-id="contest.id"
            :format="contest.format"
            :timing="{
              startsAt: contest.startsAt,
              endsAt: contest.endsAt,
              freezeMinutes: contest.freezeMinutes,
              unfrozenAt: contest.scoreboardUnfrozenAt,
            }"
            :is-manager="manager"
            :my-user-id="auth.user?.id"
          />
          <ContestStatistics
            v-else-if="activeTab === 'statistics'"
            :contest="contest"
            :active="activeTab === 'statistics'"
            :batch-id="statisticsBatchId"
            @update:batch-id="updateStatisticsBatchId"
          />
          <ContestBatchTests
            v-if="contest.permissions?.batchTest"
            v-show="activeTab === 'batch'"
            :key="contest.id"
            :active="activeTab === 'batch'"
            :contest-id="contest.id"
            @view-statistics="openBatchStatistics"
          />
        </div>
      </div>
    </template>
    <button v-else class="secondary" @click="() => load()">
      {{ $t('common.retry') }}
    </button>
  </section>
</template>

<style scoped>
.contest-header {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: start;
  gap: 24px;
}
.contest-header-main {
  min-width: 0;
}
.contest-header-schedule {
  grid-column: 1 / -1;
  margin: 0 0 20px;
}
.contest-header h1 {
  margin: 5px 0 12px;
}
.contest-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}
.contest-actions :deep(.management-button) {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-height: 34px;
  padding: 7px 12px;
  border: 1px solid color-mix(in srgb, var(--primary) 18%, var(--border));
  border-radius: 5px;
  background: color-mix(in srgb, var(--primary) 7%, var(--surface));
  color: var(--primary);
  font-size: 13px;
  font-weight: 500;
  line-height: 1.4;
  cursor: pointer;
  text-decoration: none;
  transition:
    background 0.15s,
    border-color 0.15s;
}
.contest-actions :deep(.management-button:hover) {
  background: color-mix(in srgb, var(--primary) 14%, var(--surface));
  border-color: var(--primary);
}
.contest-actions svg {
  width: 15px;
  height: 15px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.contest-actions :deep(.danger-action) {
  color: light-dark(#be123c, #fda4af);
  background: color-mix(in srgb, #e11d48 6%, var(--surface));
  border-color: color-mix(in srgb, #e11d48 16%, var(--border));
}
.contest-workspace.card {
  padding: 0;
  overflow: hidden;
}
.contest-tabs {
  display: flex;
  overflow-x: auto;
  white-space: nowrap;
  border-bottom: 1px solid var(--border);
  padding: 0 20px;
}
.contest-tabs button {
  border: 0;
  border-bottom: 3px solid transparent;
  border-radius: 0;
  background: transparent;
  color: var(--muted);
  padding: 12px 18px;
  border-bottom-width: 2px;
}
.contest-tabs button.active {
  color: var(--primary);
  border-bottom-color: var(--primary);
  background: var(--primary-soft);
}
.contest-tabs button:hover {
  color: var(--primary);
  background: var(--primary-soft);
}
.contest-panel {
  padding: 24px;
  min-height: 200px;
}
.contest-rules {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 18px;
  margin: 28px 0 16px;
}
.contest-rules > div {
  display: grid;
  gap: 5px;
}
.contest-rules dt {
  color: var(--muted);
  font-size: 0.85rem;
}
.contest-rules dd {
  margin: 0;
}
.contest-problem-row {
  display: grid;
  grid-template-columns: 50px minmax(0, 1fr) auto;
  gap: 16px;
  padding: 18px 12px;
  border-bottom: 1px solid var(--border);
  color: var(--text);
  text-decoration: none;
}
.contest-problem-row:hover {
  color: var(--primary);
  background: color-mix(in srgb, var(--primary) 7%, transparent);
}
.contest-problem-row span {
  overflow-wrap: anywhere;
}
.contest-problem-row small {
  color: var(--muted);
}
.contest-notice {
  padding: 12px 16px;
  border-left: 3px solid var(--primary);
  background: color-mix(in srgb, var(--primary) 7%, transparent);
}
@media (max-width: 640px) {
  .contest-header {
    grid-template-columns: minmax(0, 1fr);
    gap: 12px;
  }
  .contest-header-schedule {
    grid-column: 1;
  }
  .contest-tabs {
    padding: 0 6px;
  }
  .contest-tabs button {
    padding-inline: 18px;
  }
  .contest-panel {
    padding: 16px;
  }
  .contest-rules {
    grid-template-columns: 1fr;
  }
}
</style>
