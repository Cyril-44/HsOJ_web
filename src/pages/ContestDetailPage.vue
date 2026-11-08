<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { contestApi } from '../features/contest/api'
import { contestProblemPath } from '../features/contest/rules'
import type { ContestRules } from '../features/contest/types'
import ContestAccessDialog from '../features/contest/components/ContestAccessDialog.vue'
import ContestSchedule from '../features/contest/components/ContestSchedule.vue'
import ContestSubmissions from '../features/contest/components/ContestSubmissions.vue'
import ContestScoreboard from '../features/contest/components/ContestScoreboard.vue'
import MarkdownRenderer from '../shared/components/MarkdownRenderer.vue'
import ReasonAction from '../shared/components/ReasonAction.vue'
import { useDomain } from '../shared/domain/useDomain'
import { useAuthStore } from '../features/auth/stores/auth'
import { usePageTitle } from '../shared/navigation/usePageTitle'
import { getApiErrorMessage } from '../shared/api/http'
import { useNotificationMessage } from '../shared/notifications/notifications'

const route = useRoute(),
  router = useRouter(),
  auth = useAuthStore()
const { t } = useI18n()
const { domainPath } = useDomain()
const id = computed<string>(() =>
  typeof route.params.contestId === 'string' ? route.params.contestId : '',
)
const contest = ref<ContestRules | null>(null)
const submissionProblemLinks = computed(() => {
  const current = contest.value
  return current
    ? Object.fromEntries(
        current.problems.map((item) => [
          item.problemSlug,
          domainPath(contestProblemPath(current.id, item.label)),
        ]),
      )
    : {}
})
const loading = ref(true),
  acting = ref(false),
  now = ref(Date.now())
const error = useNotificationMessage('error')
const success = useNotificationMessage('success')
usePageTitle(() => contest.value?.name)
const accessOpen = ref(false),
  scopeAction = ref(false),
  scopeReason = ref('')
function openAccess(scope = false, reason = '') {
  scopeAction.value = scope
  scopeReason.value = reason
  accessOpen.value = true
}
const manager = computed(() => contest.value?.permissions?.manage === true)
const state = computed(() =>
  !contest.value || now.value < Date.parse(contest.value.startsAt)
    ? 'upcoming'
    : now.value >= Date.parse(contest.value.endsAt)
      ? 'ended'
      : 'running',
)
const tabs = computed(() => [
  'intro',
  'problems',
  'submissions',
  ...(manager.value || contest.value?.permissions?.scoreboard
    ? ['scoreboard']
    : []),
])
const activeTab = computed(() =>
  tabs.value.includes(String(route.query.tab))
    ? String(route.query.tab)
    : 'intro',
)
function selectTab(tab: string) {
  void router.replace({ query: { ...route.query, tab } })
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
    await router.push(domainPath('/contests'))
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
    <RouterLink
      class="back-link"
      :to="domainPath('/contests')"
    >
      ← {{ $t('contest.list') }}
    </RouterLink>
    <div
      v-if="loading"
      class="card status-card"
    >
      {{ $t('common.loading') }}
    </div>
    <template v-else-if="contest">
      <header class="contest-header">
        <div>
          <h1>{{ contest.name }}</h1>
          <p class="muted">
            {{ $t(`contest.format.${contest.format}`) }} ·
            {{ $t(`contest.state.${state}`) }}
          </p>
          <ContestSchedule
            :starts-at="contest.startsAt"
            :ends-at="contest.endsAt"
            :now="now"
          />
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
            :to="domainPath(`/contests/${contest.id}/edit`)"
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
          <template v-if="contest.permissions?.assignPermissions">
            <button
              type="button"
              class="management-button"
              @click="openAccess()"
            >
              <svg
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path d="M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4" /></svg>{{ $t('contest.access.title') }}
            </button>
            <ReasonAction
              :action-label="$t(contest.permissions.sitewide ? 'problemAccess.disableSitewide' : 'problemAccess.enableSitewide')"
              :auto-reason="$t(contest.permissions.sitewide ? 'problemAccess.disablePublic' : 'problemAccess.enablePublic')"
              :button-class="contest.permissions.sitewide ? 'management-button scope-button scope-enabled' : 'management-button scope-button'"
              :aria-pressed="contest.permissions.sitewide"
              @run="openAccess(true, $event)"
            />
          </template>
        </div>
      </header>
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
            <p
              v-else
              class="muted"
            >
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
            <p
              v-if="contest.format === 'csp'"
              class="contest-notice"
            >
              {{ $t('contest.resultsHidden') }}
            </p>
          </template>
          <template v-else-if="activeTab === 'problems'">
            <p
              v-if="!contest.permissions?.readProblems"
              class="status-card"
            >
              {{ $t('contest.problemsUnavailable') }}
            </p>
            <div
              v-else
              class="contest-problem-list"
            >
              <RouterLink
                v-for="item in contest.problems"
                :key="item.label"
                class="contest-problem-row"
                :to="domainPath(contestProblemPath(contest.id, item.label))"
              >
                <strong class="mono">{{ item.label }}</strong><span>{{ item.problemSlug }}</span><small>{{ item.points ?? 100 }} pts</small>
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
            :domain-id="contest.domainId"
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
        </div>
      </div>
      <ContestAccessDialog
        :open="accessOpen"
        :contest-id="contest.id"
        :owner-id="contest.createdBy"
        :scope-action="scopeAction"
        :scope-reason="scopeReason"
        @close="accessOpen = false"
        @updated="() => load()"
      />
    </template>
    <button
      v-else
      class="secondary"
      @click="() => load()"
    >
      {{ $t('common.retry') }}
    </button>
  </section>
</template>

<style scoped>
.contest-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 24px;
  flex-wrap: wrap;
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
.contest-actions :deep(.scope-button) {
  border-radius: 999px;
}
.contest-actions :deep(.scope-button.scope-enabled) {
  background: var(--primary);
  border-color: var(--primary);
  color: white;
}
.contest-actions :deep(.scope-button::before) {
  content: '＋';
  display: inline-block;
  font-size: 15px;
  line-height: 1;
}
.contest-actions :deep(.scope-button.scope-enabled::before) {
  content: '✓';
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
.contest-actions :deep(.scope-button.scope-enabled) {
  background: var(--primary);
  border-color: var(--primary);
  color: white;
}
.contest-actions :deep(.scope-button::before) {
  content: '';
  display: inline-block;
  width: 15px;
  height: 15px;
  border: 1.5px solid currentColor;
  border-radius: 50%;
  font-size: 15px;
  line-height: 1;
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
  padding: 17px 22px 14px;
}
.contest-tabs button.active {
  color: var(--primary);
  border-bottom-color: var(--primary);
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
  .contest-tabs {
    padding: 0 6px;
  }
  .contest-tabs button {
    padding-inline: 14px;
  }
  .contest-panel {
    padding: 16px;
  }
  .contest-rules {
    grid-template-columns: 1fr;
  }
}
</style>
