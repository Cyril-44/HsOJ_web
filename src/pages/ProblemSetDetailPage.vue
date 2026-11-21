<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { selectContent } from '../features/problem/statement'
import { problemApi } from '../features/problem/api'
import type { ProblemSummary } from '../features/problem/types'
import { problemSetApi } from '../features/problem-set/api'
import type {
  ProblemSetHistoryEntry,
  ProblemSetMetadata,
  ProblemSetScorePage,
} from '../features/problem-set/types'
import { useWorkspace } from '../shared/domain/useWorkspace'
import { getApiErrorMessage } from '../shared/api/http'
import { difficultyBadge } from '../features/problem/problem-meta'
import { useLocale } from '../shared/i18n/useLocale'
import ReasonAction from '../shared/components/ReasonAction.vue'

const route = useRoute()
const id = computed(() =>
  String(route.params.problemSetId ?? route.params.id),
)
const { workspacePath, teamId, isTeamWorkspace } = useWorkspace()
const inPersonalCenter = computed(
  () => route.meta.ownOnly === true || route.path.startsWith('/user/mine/'),
)
const { locale } = useLocale()
const set = ref<ProblemSetMetadata | null>(null)
const problems = ref<ProblemSummary[]>([])
const problemTotal = ref(0)
const problemPage = ref(1)
const rowsPageSize = 20
const loading = ref(true)
const error = ref('')
const problemError = ref('')
const editError = ref('')
const saving = ref(false)
const name = ref('')
const description = ref('')
const isPublic = ref(false)
const tab = ref<'problems' | 'scores' | 'history'>('problems')
const query = ref('')
const candidates = ref<ProblemSummary[]>([])
const searchLoading = ref(false)
const searchError = ref('')
let searchTimer = 0
let searchGeneration = 0
const scores = ref<ProblemSetScorePage | null>(null)
const scoreLoading = ref(false)
const scoreError = ref('')
const scorePage = ref(1)
const scoreProblemPage = ref(1)
const scorePageSize = 10
const scoreProblemPageSize = 8
const historyItems = ref<ProblemSetHistoryEntry[]>([])
const historyLoading = ref(false)
const historyError = ref('')
const historyPage = ref(1)
const historyTotal = ref(0)
const canEdit = computed(() => set.value?.canEdit ?? false)
const activeTab = computed(() => tab.value)
function problemSetsPath() {
  return isTeamWorkspace.value
    ? workspacePath('/problem-sets')
    : inPersonalCenter.value
      ? '/user/mine/problem-sets'
      : '/problem-sets'
}
let contextGeneration = 0
let problemGeneration = 0
let scoreGeneration = 0
let historyGeneration = 0

async function load() {
  const run = ++contextGeneration
  const requestedId = id.value
  loading.value = true
  error.value = ''
  try {
    const meta = await problemSetApi.get(requestedId)
    if (run !== contextGeneration || requestedId !== id.value) return
    set.value = meta
    name.value = meta.name
    description.value = meta.description
    isPublic.value = meta.isPublic
    await loadProblems(1)
  } catch (e) {
    if (run === contextGeneration) error.value = getApiErrorMessage(e)
  } finally {
    if (run === contextGeneration) loading.value = false
  }
}
async function loadProblems(target = problemPage.value) {
  if (!set.value) return
  const run = ++problemGeneration
  const requestedId = id.value
  problemError.value = ''
  try {
    const result = await problemSetApi.problems(requestedId, {
      page: target,
      pageSize: rowsPageSize,
    })
    if (run !== problemGeneration || requestedId !== id.value) return
    problems.value = result.items
    problemTotal.value = result.total
    problemPage.value = result.page
  } catch (e) {
    if (run === problemGeneration) problemError.value = getApiErrorMessage(e)
  }
}
async function updateMetadata() {
  if (!set.value) return
  const requestedId = id.value
  const generation = contextGeneration
  saving.value = true
  editError.value = ''
  try {
    const updated = await problemSetApi.update(requestedId, {
      expectedVersion: set.value.version,
      name: name.value.trim(),
      description: description.value.trim(),
      isPublic: isPublic.value,
    })
    if (generation !== contextGeneration || requestedId !== id.value) return
    set.value = updated
    name.value = set.value.name
    description.value = set.value.description
    isPublic.value = set.value.isPublic
  } catch (e) {
    if (generation === contextGeneration)
      editError.value = getApiErrorMessage(e)
  } finally {
    if (generation === contextGeneration) saving.value = false
  }
}
function searchProblems() {
  window.clearTimeout(searchTimer)
  const generation = ++searchGeneration
  searchTimer = window.setTimeout(async () => {
    searchLoading.value = true
    searchError.value = ''
    try {
      const result = await problemApi.list({
        scope: 'all',
        q: query.value.trim() || undefined,
        page: 1,
        pageSize: 10,
      })
      if (generation === searchGeneration) candidates.value = result.items
    } catch (e) {
      if (generation === searchGeneration)
        searchError.value = getApiErrorMessage(e)
    } finally {
      if (generation === searchGeneration) searchLoading.value = false
    }
  }, 250)
}
async function changeProblem(
  problem: ProblemSummary,
  action: 'addProblemId' | 'removeProblemId',
) {
  if (!set.value) return
  const requestedId = id.value
  const generation = contextGeneration
  editError.value = ''
  try {
    const updated = await problemSetApi.update(requestedId, {
      expectedVersion: set.value.version,
      [action]: problem.id,
    })
    if (generation !== contextGeneration || requestedId !== id.value) return
    set.value = updated
    scores.value = null
    await loadProblems(problemPage.value)
    if (action === 'addProblemId') query.value = ''
  } catch (e) {
    if (generation === contextGeneration)
      editError.value = getApiErrorMessage(e)
  }
}
async function loadScores(
  target = scorePage.value,
  problemTarget = scoreProblemPage.value,
) {
  if (!set.value?.canViewScores) return
  const run = ++scoreGeneration
  const requestedId = id.value
  scoreLoading.value = true
  scoreError.value = ''
  try {
    const result = await problemSetApi.scores(requestedId, {
      page: target,
      pageSize: scorePageSize,
      problemPage: problemTarget,
      problemPageSize: scoreProblemPageSize,
    })
    if (run !== scoreGeneration || requestedId !== id.value) return
    scores.value = result
    scorePage.value = scores.value.page
    scoreProblemPage.value = scores.value.problemPage
  } catch (e) {
    if (run === scoreGeneration) scoreError.value = getApiErrorMessage(e)
  } finally {
    if (run === scoreGeneration) scoreLoading.value = false
  }
}
async function loadHistory(target = historyPage.value) {
  const run = ++historyGeneration
  const requestedId = id.value
  historyLoading.value = true
  historyError.value = ''
  try {
    const result = await problemSetApi.history(requestedId, {
      page: target,
      pageSize: 10,
    })
    if (run !== historyGeneration || requestedId !== id.value) return
    historyItems.value = result.items
    historyPage.value = result.page
    historyTotal.value = result.total
  } catch (e) {
    if (run === historyGeneration) historyError.value = getApiErrorMessage(e)
  } finally {
    if (run === historyGeneration) historyLoading.value = false
  }
}
async function restore(entry: ProblemSetHistoryEntry) {
  if (!set.value) return
  const requestedId = id.value
  const generation = contextGeneration
  historyError.value = ''
  try {
    const updated = await problemSetApi.restore(
      requestedId,
      entry.version,
      set.value.version,
    )
    if (generation !== contextGeneration || requestedId !== id.value) return
    set.value = updated
    scores.value = null
    name.value = set.value.name
    description.value = set.value.description
    isPublic.value = set.value.isPublic
    await loadProblems(problemPage.value)
    await loadHistory(historyPage.value)
  } catch (e) {
    if (generation === contextGeneration)
      historyError.value = getApiErrorMessage(e)
  }
}
function title(problem: ProblemSummary) {
  return (
    selectContent(problem.currentRevision.branches, locale.value)?.title ??
    problem.slug
  )
}
function tagList(problem: ProblemSummary) {
  return problem.tags ?? []
}
function scoreFor(
  row: NonNullable<typeof scores.value>['items'][number],
  problemId: string,
) {
  return row.scores.find((score) => score.problemId === problemId)?.score
}
watch(tab, (next) => {
  if (next === 'scores' && !scores.value) void loadScores(1, 1)
  if (next === 'history' && historyItems.value.length === 0) void loadHistory(1)
})
watch(query, searchProblems)
watch(
  [id, teamId],
  () => {
    contextGeneration++
    problemGeneration++
    scoreGeneration++
    historyGeneration++
    searchGeneration++
    window.clearTimeout(searchTimer)
    saving.value = false
    loading.value = true
    searchLoading.value = false
    set.value = null
    problems.value = []
    problemTotal.value = 0
    problemPage.value = 1
    scores.value = null
    scorePage.value = 1
    scoreProblemPage.value = 1
    historyItems.value = []
    historyPage.value = 1
    historyTotal.value = 0
    name.value = ''
    description.value = ''
    isPublic.value = false
    tab.value = 'problems'
    error.value = ''
    problemError.value = ''
    editError.value = ''
    scoreError.value = ''
    historyError.value = ''
    query.value = ''
    candidates.value = []
    void load()
  },
  { immediate: true },
)
onBeforeUnmount(() => {
  window.clearTimeout(searchTimer)
  searchGeneration++
  contextGeneration++
  problemGeneration++
  scoreGeneration++
  historyGeneration++
})
</script>

<template>
  <section class="page problem-set-detail">
    <div
      v-if="loading"
      class="card status-card"
    >
      {{ $t('common.loading') }}
    </div>
    <div
      v-else-if="error"
      class="card status-card"
      role="alert"
    >
      {{ error }}
      <button
        class="primary"
        @click="load"
      >
        {{ $t('common.retry') }}
      </button>
    </div>
    <template v-else-if="set">
      <div class="page-heading">
        <div>
          <RouterLink
            class="set-back-link"
            :to="problemSetsPath()"
          >
            {{ $t('problemSet.title') }}
          </RouterLink>
          <h1>{{ set.name }}</h1>
          <p class="muted">
            {{ set.description || $t('problemSet.noDescription') }}
          </p>
          <small>{{
            set.isPublic
              ? $t('problemSet.publicScope')
              : $t('problemSet.privateScope')
          }}
            · v{{ set.version }}</small>
        </div>
      </div>
      <div
        class="set-tabs"
        role="tablist"
      >
        <button
          role="tab"
          :aria-selected="activeTab === 'problems'"
          :class="{ active: activeTab === 'problems' }"
          @click="tab = 'problems'"
        >
          {{ $t('problemSet.problems') }}
        </button>
        <button
          v-if="set.canViewScores"
          role="tab"
          :aria-selected="activeTab === 'scores'"
          :class="{ active: activeTab === 'scores' }"
          @click="tab = 'scores'"
        >
          {{ $t('problemSet.scores') }}
        </button>
        <button
          v-if="canEdit"
          role="tab"
          :aria-selected="activeTab === 'history'"
          :class="{ active: activeTab === 'history' }"
          @click="tab = 'history'"
        >
          {{ $t('problemSet.history') }}
        </button>
      </div>
      <p
        v-if="editError"
        class="error-text"
        role="alert"
      >
        {{ editError }}
      </p>
      <template v-if="activeTab === 'problems'">
        <form
          v-if="canEdit"
          class="card set-form"
          @submit.prevent="updateMetadata"
        >
          <div class="metadata-fields">
            <label>{{ $t('problemSet.name')
            }}<input
              v-model="name"
              required
            ></label><label>{{ $t('problemSet.description')
            }}<textarea
              v-model="description"
              rows="2"
            /></label><label class="check"><input
              v-model="isPublic"
              type="checkbox"
            >{{
              $t('problemSet.public')
            }}</label>
          </div>
          <button
            class="primary"
            :disabled="saving"
          >
            {{ saving ? $t('common.loading') : $t('common.save') }}
          </button>
          <small class="muted">{{
            set.teamId
              ? $t('problemSet.teamEditors')
              : $t('problemSet.personalEditors')
          }}</small>
        </form>
        <p
          v-if="problemError"
          class="error-text"
          role="alert"
        >
          {{ problemError }}
          <button
            class="secondary"
            @click="() => loadProblems()"
          >
            {{ $t('common.retry') }}
          </button>
        </p>
        <div
          v-if="canEdit"
          class="card add-problem"
        >
          <label>{{ $t('problemSet.addProblem')
          }}<input
            v-model="query"
            type="search"
            :placeholder="$t('problemSet.searchProblems')"
          ></label><span
            v-if="searchLoading"
            class="muted"
          >{{
            $t('common.loading')
          }}</span>
          <p
            v-if="searchError"
            class="error-text"
          >
            {{ searchError }}
            <button
              class="secondary"
              @click="searchProblems"
            >
              {{ $t('common.retry') }}
            </button>
          </p>
          <div
            v-for="item in candidates.filter(
              (candidate) =>
                !problems.some((problem) => problem.id === candidate.id),
            )"
            :key="item.id"
            class="candidate"
          >
            <span>{{ item.slug }} · {{ title(item) }}</span><button
              class="secondary"
              type="button"
              @click="changeProblem(item, 'addProblemId')"
            >
              {{ $t('problemSet.add') }}
            </button>
          </div>
        </div>
        <div
          v-if="!problems.length && !problemError"
          class="card status-card"
        >
          {{ $t('problemSet.noProblems') }}
        </div>
        <div
          v-else
          class="card problem-list-table set-problem-table"
        >
          <div class="problem-list-row problem-list-head">
            <span class="problem-status-col">{{ $t('problem.state') }}</span><span>{{ $t('problem.slug') }}</span><span>{{ $t('problem.name') }}</span><span>{{ $t('problem.tags') }}</span><span class="problem-stat-col">{{ $t('problem.difficulty') }}</span><span
              v-if="canEdit"
              class="remove-heading"
            >{{
              $t('common.actions')
            }}</span>
          </div>
          <div
            v-for="problem in problems"
            :key="problem.id"
            class="problem-list-row"
          >
            <span
              class="problem-status-col problem-status"
              :class="
                problem.myStatus ? `problem-status--${problem.myStatus}` : ''
              "
              :title="
                problem.myStatus
                  ? $t(`problem.myStatus.${problem.myStatus}`)
                  : undefined
              "
            >{{
              problem.myStatus === 'solved'
                ? '✓'
                : problem.myStatus === 'attempted'
                  ? '✗'
                  : ''
            }}</span>
            <RouterLink
              class="mono"
              :to="workspacePath(`/problems/${problem.slug}`)"
            >
              {{ problem.slug }}
            </RouterLink>
            <RouterLink
              class="problem-name"
              :to="workspacePath(`/problems/${problem.slug}`)"
            >
              {{ title(problem) }}
            </RouterLink>
            <span class="problem-tags"><span
              v-for="tag in tagList(problem)"
              :key="tag"
              class="problem-tag"
            >{{ tag }}</span><span
              v-if="!tagList(problem).length"
              class="muted"
            >—</span></span>
            <span class="problem-stat-col">{{
              difficultyBadge(problem.difficulty) || '—'
            }}</span>
            <ReasonAction
              v-if="canEdit"
              :action-label="$t('problemSet.remove')"
              :auto-reason="$t('problemSet.removeConfirm')"
              button-class="secondary remove-button"
              @run="() => changeProblem(problem, 'removeProblemId')"
            />
          </div>
        </div>
        <div
          v-if="problemTotal > rowsPageSize"
          class="pager"
        >
          <button
            class="secondary"
            :disabled="problemPage <= 1"
            @click="() => loadProblems(problemPage - 1)"
          >
            {{ $t('problemSet.previous') }}
          </button><span>{{ problemPage }} /
            {{ Math.ceil(problemTotal / rowsPageSize) }}</span><button
            class="secondary"
            :disabled="problemPage >= Math.ceil(problemTotal / rowsPageSize)"
            @click="() => loadProblems(problemPage + 1)"
          >
            {{ $t('problemSet.next') }}
          </button>
        </div>
      </template>
      <template v-else-if="activeTab === 'scores'">
        <p
          v-if="scoreError"
          class="error-text"
          role="alert"
        >
          {{ scoreError }}
          <button
            class="secondary"
            @click="() => loadScores()"
          >
            {{ $t('common.retry') }}
          </button>
        </p>
        <div
          v-else-if="scoreLoading"
          class="card status-card"
        >
          {{ $t('common.loading') }}
        </div>
        <div
          v-else-if="scores"
          class="scores-wrap"
        >
          <div
            v-if="!scores.items.length"
            class="card status-card"
          >
            {{ $t('problemSet.noScores') }}
          </div>
          <div
            v-else
            class="card scores-scroll"
          >
            <table>
              <thead>
                <tr>
                  <th>{{ $t('problemSet.member') }}</th>
                  <th
                    v-for="problem in scores.problems"
                    :key="problem.id"
                  >
                    <RouterLink :to="workspacePath(`/problems/${problem.slug}`)">
                      {{
                        problem.slug
                      }}
                    </RouterLink>
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="row in scores.items"
                  :key="row.userId"
                >
                  <th>{{ row.displayName }}</th>
                  <td
                    v-for="problem in scores.problems"
                    :key="problem.id"
                  >
                    {{ scoreFor(row, problem.id) ?? '—' }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <div class="pager">
            <button
              class="secondary"
              :disabled="scorePage <= 1"
              @click="() => loadScores(scorePage - 1, scoreProblemPage)"
            >
              {{ $t('problemSet.previous') }}
            </button><span>{{ scorePage }} /
              {{ Math.max(1, Math.ceil(scores.total / scorePageSize)) }}</span><button
              class="secondary"
              :disabled="scorePage >= Math.ceil(scores.total / scorePageSize)"
              @click="() => loadScores(scorePage + 1, scoreProblemPage)"
            >
              {{ $t('problemSet.next') }}
            </button><button
              class="secondary"
              :disabled="scoreProblemPage <= 1"
              @click="() => loadScores(scorePage, scoreProblemPage - 1)"
            >
              {{ $t('problemSet.previousProblems') }}
            </button><span>{{ scoreProblemPage }} /
              {{
                Math.max(
                  1,
                  Math.ceil(scores.problemTotal / scoreProblemPageSize),
                )
              }}</span><button
              class="secondary"
              :disabled="
                scoreProblemPage >=
                  Math.ceil(scores.problemTotal / scoreProblemPageSize)
              "
              @click="() => loadScores(scorePage, scoreProblemPage + 1)"
            >
              {{ $t('problemSet.nextProblems') }}
            </button>
          </div>
        </div>
      </template>
      <template v-else>
        <p
          v-if="historyError"
          class="error-text"
          role="alert"
        >
          {{ historyError }}
          <button
            class="secondary"
            @click="() => loadHistory()"
          >
            {{ $t('common.retry') }}
          </button>
        </p>
        <div
          v-else-if="historyLoading"
          class="card status-card"
        >
          {{ $t('common.loading') }}
        </div>
        <div
          v-else-if="!historyItems.length"
          class="card status-card"
        >
          {{ $t('problemSet.noHistory') }}
        </div>
        <div
          v-else
          class="card history-list"
        >
          <div
            v-for="entry in historyItems"
            :key="entry.version"
            class="history-row"
          >
            <span>v{{ entry.version }} · {{ entry.name }} ·
              {{
                entry.isPublic
                  ? $t('problemSet.public')
                  : $t('problemSet.private')
              }}
              · {{ new Date(entry.createdAt).toLocaleString() }}</span><ReasonAction
              :action-label="$t('problemSet.restore')"
              :auto-reason="$t('problemSet.restoreConfirm')"
              :disabled="entry.version === set.version"
              button-class="secondary"
              @run="() => restore(entry)"
            />
          </div>
        </div>
        <div
          v-if="historyTotal > 10"
          class="pager"
        >
          <button
            class="secondary"
            :disabled="historyPage <= 1"
            @click="() => loadHistory(historyPage - 1)"
          >
            {{ $t('problemSet.previous') }}
          </button><span>{{ historyPage }} / {{ Math.ceil(historyTotal / 10) }}</span><button
            class="secondary"
            :disabled="historyPage >= Math.ceil(historyTotal / 10)"
            @click="() => loadHistory(historyPage + 1)"
          >
            {{ $t('problemSet.next') }}
          </button>
        </div>
      </template>
    </template>
  </section>
</template>
<style scoped>
.problem-set-detail {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.set-back-link {
  color: var(--primary);
  font-size: 0.875rem;
  text-decoration: none;
}
.page-heading p {
  margin: 6px 0;
}
.set-tabs {
  display: flex;
  gap: 6px;
  border-bottom: 1px solid var(--border);
  overflow: auto;
}
.set-tabs button {
  border: 0;
  background: none;
  color: inherit;
  padding: 10px 14px;
  border-bottom: 2px solid transparent;
  white-space: nowrap;
}
.set-tabs button.active {
  color: #4c6ef5;
  border-color: #4c6ef5;
}
.set-form,
.add-problem {
  padding: 14px;
  display: grid;
  gap: 10px;
}
.metadata-fields {
  display: grid;
  grid-template-columns: minmax(160px, 1fr) minmax(240px, 2fr) auto;
  align-items: end;
  gap: 12px;
}
.metadata-fields label,
.add-problem label {
  display: grid;
  gap: 5px;
}
.metadata-fields input:not([type='checkbox']),
.metadata-fields textarea,
.add-problem input {
  padding: 8px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface);
  color: inherit;
}
.check {
  display: flex !important;
  align-items: center;
  gap: 7px;
}
.add-problem {
  max-width: 640px;
}
.candidate,
.history-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  padding: 6px 0;
}
.set-problem-table {
  overflow: auto;
}
.set-problem-table .problem-list-row {
  grid-template-columns:
    44px 100px minmax(150px, 1.3fr) minmax(120px, 1fr)
    90px 90px;
  min-width: 760px;
}
.set-problem-table:not(:has(.remove-heading)) .problem-list-row {
  grid-template-columns:
    44px 100px minmax(150px, 1.3fr) minmax(120px, 1fr)
    90px;
}
.set-problem-table .problem-name {
  color: inherit;
  text-decoration: none;
}
.remove-button {
  padding: 5px 8px;
}
.pager {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  flex-wrap: wrap;
}
.scores-scroll {
  overflow: auto;
}
.scores-scroll table {
  border-collapse: collapse;
  white-space: nowrap;
  min-width: 100%;
}
.scores-scroll th,
.scores-scroll td {
  padding: 10px 12px;
  border-bottom: 1px solid var(--border);
  text-align: center;
}
.scores-scroll th:first-child {
  text-align: left;
  position: sticky;
  left: 0;
  background: var(--surface);
}
.history-list {
  padding: 10px 16px;
}
.history-row {
  border-bottom: 1px solid var(--border);
}
.error-text {
  color: #c92a2a;
}
@media (max-width: 700px) {
  .metadata-fields {
    grid-template-columns: 1fr;
  }
  .page-heading {
    align-items: flex-start;
  }
  .history-row {
    align-items: flex-start;
    flex-direction: column;
  }
  .scores-scroll table {
    font-size: 13px;
  }
}
</style>
