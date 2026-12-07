<script setup lang="ts">
import { downloadFile } from '../features/file/api'
import { useNotificationMessage } from '../shared/notifications/notifications'
import { formatScore } from '../shared/format/score'
import { formatCodeLengthKb } from '../shared/format/code-length'
import { computed, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import {
  submissionApi,
  subscribeSubmissionEvents,
} from '../features/submission/api'
import { mergeSubmission } from '../features/submission/live'
import { problemApi } from '../features/problem/api'
import { contestApi } from '../features/contest/api'
import { contestProblemPath } from '../features/contest/rules'
import type { ProblemDetail } from '../features/problem/types'
import {
  findEntryByRef,
  languageDisplayName,
  LANGUAGE_CATALOG,
} from '../features/problem/problem-languages'
import type {
  SubmissionRevision,
  SubmissionView,
} from '../features/submission/types'
import SubmissionCaseList from '../features/submission/components/SubmissionCaseList.vue'
import SourceCode from '../shared/components/SourceCode.vue'
import TerminalOutput from '../shared/components/TerminalOutput.vue'
import VerdictBadge from '../shared/components/VerdictBadge.vue'
import { getApiErrorMessage } from '../shared/api/http'
import ReasonAction from '../shared/components/ReasonAction.vue'
import SubmissionSharingControls from '../features/submission/components/SubmissionSharingControls.vue'
import UserIdentity from '../shared/components/UserIdentity.vue'

/**
 * 提交详情：总分/总耗时/最长耗时/最大内存/代码 + 按子任务分组的测试点列表
 * （下拉展开持久化工件详情）。只为正在评测的当前修订连接 SSE，
 * 已完成记录及历史修订不轮询、不自动重载。
 */
const route = useRoute()
const router = useRouter()
const { t } = useI18n()
const submissionId = computed(() => String(route.params.id ?? ''))
const submission = ref<SubmissionView | null>(null)
/** 题目语言元数据（displayName/编译选项）：尽力获取，失败不影响展示。 */
const problemDetail = ref<ProblemDetail | null>(null)
const view = ref<'cases' | 'source' | 'revisions'>('cases')
const isLoading = ref(true)
const hasError = ref(false)
const errorMessage = useNotificationMessage('error')
const actionMessage = useNotificationMessage('success')
const eventMessage = ref('')
const isacting = ref(false)
let eventController: AbortController | null = null
let loadGeneration = 0
let disposed = false

const revision = computed(() => submission.value?.currentRevision)
const isBatchChild = computed(() => Boolean(submission.value?.batchId))
const resultsHidden = computed(
  () => submission.value?.resultVisibility === 'compile_only',
)
const aggregateResults = computed(
  () => submission.value?.resultVisibility === 'aggregate',
)
const contestProblemLink = ref('')
const isRunning = computed(() =>
  ['queued', 'running'].includes(revision.value?.status ?? ''),
)
/** 正在浏览的历史修订；null = 最新评测结果。 */
const viewingRevision = ref<SubmissionRevision | null>(null)
const shownRevision = computed(() => viewingRevision.value ?? revision.value)
const hasCompilationLog = computed(
  () =>
    Boolean(shownRevision.value?.compileOutput) ||
    (shownRevision.value?.verdictCode ?? shownRevision.value?.verdict) ===
      'compile_error',
)
const compilationStatus = computed(() => {
  const current = shownRevision.value
  if (current?.compilationStatus) return current.compilationStatus
  if (current?.status === 'queued') return 'pending'
  if (current?.progress?.phase === 'compiling') return 'compiling'
  return resultsHidden.value ? 'pending' : undefined
})
const hasCompilationInfo = computed(
  () =>
    resultsHidden.value ||
    hasCompilationLog.value ||
    Boolean(compilationStatus.value),
)
const compilationInfo = computed(() => {
  if (!hasCompilationLog.value) return { text: '', truncated: false }
  const current = shownRevision.value
  const log =
    current?.compileOutput?.preview ??
    current?.message ??
    current?.cases?.find((item) => item.message)?.message ??
    ''
  const bytes = new TextEncoder().encode(log)
  return {
    text: new TextDecoder().decode(bytes.slice(0, 1024), { stream: true }),
    truncated: current?.compileOutput?.truncated || bytes.length > 1024,
  }
})
function viewRevision(item: SubmissionRevision) {
  eventController?.abort()
  viewingRevision.value = item
  view.value = 'cases'
}
function backToLatest() {
  viewingRevision.value = null
  subscribeEvents()
}
function goBack() {
  if (window.history.state?.back != null) {
    router.back()
    return
  }
  const current = submission.value
  void router.replace(
    current?.contestId &&
      current.contestId !== '00000000-0000-0000-0000-000000000000'
      ? `/contests/${current.contestId}?tab=submissions`
      : current && !current.temporary
        ? `/problems/${current.problemSlug}/submissions`
        : '/submissions',
  )
}

/** 代码框头部行：语言显示名 + 钉死的编译选项。 */
const sourceMeta = computed(() => {
  const ref = submission.value?.language ?? ''
  if (ref === 'output_only') return t('outputAnswers.title')
  const entry = findEntryByRef(problemDetail.value, ref)
  if (!entry) {
    const [language, version] = ref.split('/')
    return `${languageDisplayName(language || '')} ${version || ''}`.trim()
  }
  const display =
    LANGUAGE_CATALOG.find(
      (item) =>
        item.language === entry.language && item.version === entry.version,
    )?.displayName ?? `${entry.language} ${entry.version}`.trim()
  return display
})
const sourceOptions = computed(
  () =>
    findEntryByRef(problemDetail.value, submission.value?.language ?? '')
      ?.options,
)

async function loadSubmission() {
  const generation = ++loadGeneration
  const id = submissionId.value
  try {
    const result = await submissionApi.detail(id)
    if (disposed || generation !== loadGeneration) return
    submission.value = mergeSubmission(submission.value, result)
    const current = submission.value
    if (current.batchId) {
      if (view.value === 'revisions' || viewingRevision.value) {
        viewingRevision.value = null
        view.value = 'cases'
      }
    }
    if (
      current.contestId &&
      current.contestId !== '00000000-0000-0000-0000-000000000000'
    ) {
      void contestApi
        .detail(current.contestId)
        .then((contest) => {
          if (disposed || generation !== loadGeneration) return
          const target = contest.problems.find(
            (item) => item.problemSlug === current.problemSlug,
          )
          if (target) {
            contestProblemLink.value = contestProblemPath(
              contest.id,
              target.label,
            )
            return contestApi
              .problem(contest.id, target.label)
              .then((result) => {
                if (!disposed && generation === loadGeneration)
                  problemDetail.value = result.problem
              })
          }
        })
        .catch(() => undefined)
    } else if (!current.temporary)
      void problemApi
        .detail(current.problemSlug)
        .then((detail) => {
          if (!disposed && generation === loadGeneration)
            problemDetail.value = detail
        })
        .catch(() => undefined)
    hasError.value = false
    subscribeEvents()
  } catch (error: unknown) {
    if (disposed || generation !== loadGeneration) return
    hasError.value = true
    errorMessage.value = getApiErrorMessage(
      error,
      t('submission.notFoundOrForbidden'),
    )
  } finally {
    if (!disposed && generation === loadGeneration) isLoading.value = false
  }
}

function automaticRejudgeReason() {
  return t('submission.reasons.rejudge')
}

async function rejudge(reason: string) {
  isacting.value = true
  actionMessage.value = ''
  try {
    submission.value = await submissionApi.rejudge(
      submissionId.value,
      reason.trim() || automaticRejudgeReason(),
    )
    actionMessage.value = t('submission.rejudgeCreated')
    viewingRevision.value = null
    subscribeEvents()
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    isacting.value = false
  }
}

function subscribeEvents() {
  eventController?.abort()
  if (
    disposed ||
    !isRunning.value ||
    viewingRevision.value ||
    view.value === 'revisions'
  )
    return
  const id = submissionId.value
  const controller = new AbortController()
  eventController = controller
  void subscribeSubmissionEvents(id, {
    signal: controller.signal,
    onSnapshot(snapshot) {
      if (controller.signal.aborted || disposed || id !== submissionId.value)
        return
      submission.value = mergeSubmission(submission.value, snapshot)
      eventMessage.value = new Date().toLocaleTimeString()
      if (!isRunning.value) controller.abort()
    },
    onConnection(connected) {
      if (controller.signal.aborted || disposed || id !== submissionId.value)
        return
      eventMessage.value = connected
        ? new Date().toLocaleTimeString()
        : t('submission.sseFallback')
    },
  })
}
watch(view, (next, previous) => {
  if (next === 'revisions') eventController?.abort()
  else if (previous === 'revisions' && !viewingRevision.value) subscribeEvents()
})

const runningCases = computed(
  () =>
    shownRevision.value?.cases?.filter((item) => item.status === 'running') ??
    [],
)
const liveProgress = computed(() => {
  const item = shownRevision.value
  return item && ['queued', 'running'].includes(item.status)
    ? item.progress
    : undefined
})

function formatTime(value: string | null) {
  return value ? new Date(value).toLocaleString() : '—'
}

function formatMemory(kb: number): string {
  if (kb >= 1024 * 1024) return `${(kb / 1024 / 1024).toFixed(1)} GiB`
  if (kb >= 1024) return `${(kb / 1024).toFixed(1)} MiB`
  return `${kb} KiB`
}

function triggerLabel(item: SubmissionRevision) {
  return t(`submission.trigger.${item.trigger}`)
}

watch(
  submissionId,
  () => {
    eventController?.abort()
    submission.value = null
    problemDetail.value = null
    viewingRevision.value = null
    contestProblemLink.value = ''
    eventMessage.value = ''
    view.value = 'cases'
    isLoading.value = true
    void loadSubmission()
  },
  { immediate: true },
)
onUnmounted(() => {
  disposed = true
  loadGeneration++
  eventController?.abort()
})
async function downloadCompileOutput() {
  if (!shownRevision.value?.compileOutput?.fileId) return
  try {
    await downloadFile(
      shownRevision.value.compileOutput.fileId,
      'compile-output.txt',
      'userdata',
    )
  } catch (error) {
    errorMessage.value = getApiErrorMessage(error)
  }
}
</script>

<template>
  <section class="page submission-detail">
    <div class="submission-heading">
      <button
        class="back-link"
        type="button"
        @click="goBack"
      >
        ← {{ $t('common.back') }}
      </button>
      <h1>{{ $t('submission.detail') }}</h1>
      <div class="heading-actions">
        <RouterLink
          v-if="submission?.temporary"
          class="secondary"
          :to="`/submissions/temporary/new?fork=${submission.id}`"
        >
          {{ $t('fork.temporary') }}
        </RouterLink>
        <ReasonAction
          v-if="submission && submission.canRejudge !== false"
          :action-label="$t('submission.rejudge')"
          :auto-reason="automaticRejudgeReason()"
          button-class="primary"
          :disabled="isacting || isRunning"
          @run="rejudge"
        />
      </div>
    </div>
    <template v-if="isLoading" />
    <div
      v-else-if="hasError"
      class="card status-card"
    >
      <button
        class="primary"
        type="button"
        @click="loadSubmission"
      >
        {{ $t('common.retry') }}
      </button>
    </div>
    <div
      v-else-if="submission"
      class="submission-layout"
    >
      <div class="submission-workspace">
        <div class="submission-tabs">
          <button
            :class="{ active: view === 'cases' }"
            type="button"
            @click="view = 'cases'"
          >
            {{
              $t(
                resultsHidden
                  ? 'submission.compileOutput'
                  : 'submission.casesTab',
              )
            }}
          </button>
          <button
            :class="{ active: view === 'source' }"
            type="button"
            @click="view = 'source'"
          >
            {{ $t('submission.sourceTab') }}
          </button>
          <button
            v-if="!isBatchChild"
            :class="{ active: view === 'revisions' }"
            type="button"
            @click="view = 'revisions'"
          >
            {{ $t('submission.revisionsTab') }}
          </button>
        </div>

        <div class="submission-panel">
          <div
            v-if="!resultsHidden && !aggregateResults && liveProgress"
            class="card judge-progress"
            role="status"
            aria-live="polite"
          >
            <div class="judge-progress-heading">
              <strong>{{
                $t(`submission.phase.${liveProgress.phase}`)
              }}</strong>
              <span>{{
                $t('submission.progressCount', {
                  completed: liveProgress.completed,
                  total: liveProgress.total,
                })
              }}</span>
            </div>
            <progress
              :value="liveProgress.completed"
              :max="liveProgress.total || 1"
            />
            <p
              v-if="runningCases.length"
              class="judge-progress-running"
            >
              {{ $t('submission.runningCases') }}
              <span
                v-for="item in runningCases"
                :key="item.caseId"
                class="mono"
              >#{{ item.caseNo }}</span>
            </p>
          </div>

          <div
            v-if="shownRevision?.message && !hasCompilationLog"
            class="card result-message"
            role="status"
          >
            <h2>{{ $t('workspaceUpdates.diagnostic') }}</h2>
            <pre class="mono">{{ shownRevision.message }}</pre>
          </div>
          <p
            v-if="isRunning && !viewingRevision"
            class="muted"
          >
            {{ $t('submission.liveUpdate') }}：{{
              eventMessage || t('submission.connecting')
            }}
          </p>

          <!-- 历史修订浏览提示：数据可能已变，输入/答案不提供下载 -->
          <div
            v-if="viewingRevision"
            class="card history-banner"
            role="status"
          >
            <span>
              {{
                $t('submission.historyBanner', {
                  n: viewingRevision.revisionNo,
                  time: formatTime(viewingRevision.createdAt),
                })
              }}
            </span>
            <button
              type="button"
              class="secondary"
              @click="backToLatest"
            >
              {{ $t('submission.historyBack') }}
            </button>
          </div>

          <div
            v-if="view === 'cases' && hasCompilationInfo"
            class="card compile-output"
          >
            <div class="compilation-heading">
              <h2>{{ $t('submission.compileOutput') }}</h2>
              <span
                v-if="compilationStatus"
                class="compilation-status"
                :data-status="compilationStatus"
                role="status"
              >{{ $t(`contest.compilation.${compilationStatus}`) }}</span>
            </div>
            <TerminalOutput
              v-if="compilationInfo.text"
              :text="compilationInfo.text"
            />
            <button
              v-if="shownRevision?.compileOutput?.fileId"
              type="button"
              class="small-button"
              @click="downloadCompileOutput"
            >
              {{ $t('drive.download') }}
            </button>
            <p
              v-if="compilationInfo.truncated"
              class="muted"
            >
              {{ $t('submission.artifact.truncated') }}
            </p>
          </div>

          <!-- 测试点：子任务分组 + 下拉详情（历史修订同样可浏览） -->
          <SubmissionCaseList
            v-if="
              view === 'cases' &&
              shownRevision &&
              !resultsHidden &&
              !aggregateResults
            "
            :key="shownRevision.id"
            :cases="shownRevision.cases ?? []"
            :files-available="submission.caseFilesAvailable !== false"
            :subtask-results="shownRevision.subtaskResults"
            :problem-slug="submission.problemSlug"
            :submission-id="submission.id"
            :revision-id="shownRevision.id"
            :testdata-downloads="
              submission.temporary && !viewingRevision
            "
          />

          <div
            v-else-if="view === 'cases' && aggregateResults"
            class="card"
            role="status"
          >
            <p class="muted">{{ $t('submission.aggregateCasesHidden') }}</p>
          </div>

          <div
            v-else-if="view === 'source'"
            class="card"
          >
            <p
              v-if="!submission.sourceAvailable"
              class="muted"
            >
              {{
                $t('submission.sourceUnavailable', {
                  permission: submission.codePermission,
                })
              }}
            </p>
            <div
              v-else-if="submission.answers?.length"
              class="answer-history"
            >
              <details
                v-for="file in submission.answers"
                :key="file.name"
                open
              >
                <summary>{{ file.name }} · {{ file.bytes }} B</summary>
                <p
                  v-if="file.truncated"
                  class="muted"
                >
                  {{ $t('outputAnswers.storedPreviewHint') }}
                </p>
                <pre>{{ file.preview }}</pre>
              </details>
            </div>
            <SourceCode
              v-else
              :source="submission.source ?? ''"
              :language="submission.language"
              :meta="sourceMeta"
              :meta-hint="sourceOptions"
            />
          </div>

          <!-- 修订历史（持久化，含重测） -->
          <div
            v-else-if="!isBatchChild && view === 'revisions'"
            class="card data-table"
          >
            <div class="data-row data-head submission-revision-grid">
              <span>{{ $t('problem.revision') }}</span>
              <span>{{ $t('submission.triggerLabel') }}</span>
              <span>{{ $t('testdata.changedBy') }}</span>
              <span>{{ $t('problemEditor.reason') }}</span>
              <span>{{ $t('problem.state') }}</span>
              <span>{{ $t('submission.totalScore') }}</span>
              <span>{{ $t('problem.createdAt') }}</span>
              <span>{{ $t('submission.finishedAt') }}</span>
            </div>
            <button
              v-for="item in submission.revisions"
              :key="item.id"
              class="data-row submission-revision-grid revision-row"
              type="button"
              @click="viewRevision(item)"
            >
              <span class="mono">#{{ item.revisionNo }}</span>
              <span>{{ triggerLabel(item) }}</span>
              <UserIdentity
                :user-id="item.requestedBy"
                :link="false"
                compact
              />
              <span class="table-note">{{ item.reason || '—' }}</span>
              <span>
                <VerdictBadge
                  v-if="!resultsHidden"
                  size="sm"
                  :verdict-code="item.verdictCode"
                  :verdict="item.verdict"
                  :status="item.status"
                />
                <span v-else>{{
                  $t(
                    `contest.compilation.${item.compilationStatus || 'pending'}`,
                  )
                }}</span>
              </span>
              <span>{{ resultsHidden ? '—' : formatScore(item.score) }}</span>
              <span>{{ formatTime(item.createdAt) }}</span>
              <span>
                {{ formatTime(item.finishedAt) }}
                <span class="revision-open">{{ $t('common.view') }}</span>
              </span>
            </button>
          </div>
        </div>
      </div>
      <aside class="card submission-sidebar">
        <RouterLink
          v-if="!submission.temporary"
          class="sidebar-problem"
          :to="contestProblemLink || `/problems/${submission.problemSlug}`"
        >
          <span class="mono">{{ submission.problemSlug }}</span>
          <strong>{{
            submission.problemTitle ||
              problemDetail?.currentRevision?.branches?.[0]?.title ||
              submission.problemSlug
          }}</strong>
        </RouterLink>
        <h2 v-else>
          {{ $t('temporarySubmission.label') }}
        </h2>
        <span class="sidebar-id mono">{{ submission.id }}</span>
        <div
          v-if="shownRevision && !resultsHidden"
          class="card submission-summary"
        >
          <div class="submission-summary-verdict">
            <VerdictBadge
              :verdict-code="shownRevision.verdictCode"
              :verdict="shownRevision.verdict"
              :status="shownRevision.status"
            />
            <span class="muted submission-summary-trigger">
              {{ triggerLabel(shownRevision) }} ·
              {{ formatTime(shownRevision.createdAt) }}
            </span>
          </div>
          <div class="submission-summary-stats">
            <div class="summary-stat summary-stat--score">
              <span>{{ $t('submission.totalScore') }}</span>
              <strong>
                {{ formatScore(shownRevision.score) }}
                <template v-if="shownRevision.maxScore !== undefined">
                  / {{ shownRevision.maxScore }}
                </template>
              </strong>
            </div>
            <div class="summary-stat">
              <span>{{ $t('submission.totalTime') }}</span>
              <strong>{{ shownRevision.totalTimeMs }} ms</strong>
            </div>
            <div class="summary-stat">
              <span>{{ $t('submission.maxTime') }}</span>
              <strong>{{ shownRevision.maxTimeMs ?? 0 }} ms</strong>
            </div>
            <div class="summary-stat">
              <span>{{ $t('submission.peakMemory') }}</span>
              <strong>{{ formatMemory(shownRevision.peakMemoryKb) }}</strong>
            </div>
          </div>
        </div>
        <dl class="submission-metadata">
          <div>
            <dt>{{ $t('submission.submitter') }}</dt>
            <dd>
              <span
                v-if="submission.batchContestant"
                class="batch-contestant-submitter"
                >{{ submission.batchContestant }}</span
              >
              <UserIdentity v-else :user-id="submission.userId" compact />
            </dd>
          </div>
          <div>
            <dt>{{ $t('problemSubmit.language') }}</dt>
            <dd>{{ sourceMeta }}</dd>
          </div>
          <div>
            <dt>{{ $t('submission.codeLength') }}</dt>
            <dd>{{ formatCodeLengthKb(submission.codeBytes) }}</dd>
          </div>
          <div>
            <dt>{{ $t('submission.submittedAt') }}</dt>
            <dd>
              <time :datetime="submission.createdAt">{{
                formatTime(submission.createdAt)
              }}</time>
            </dd>
          </div>
          <div v-if="!resultsHidden && shownRevision?.finishedAt">
            <dt>{{ $t('submission.finishedAt') }}</dt>
            <dd>{{ formatTime(shownRevision.finishedAt) }}</dd>
          </div>
        </dl>
        <SubmissionSharingControls
          v-if="submission.canEditSharing"
          :id="submission.id"
          :key="submission.id"
          :sharing="submission.sharing"
          @change="submission.sharing = $event"
        />
      </aside>
    </div>
  </section>
</template>

<style scoped>
.submission-detail {
  min-width: 0;
}
.submission-heading {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 16px;
}
.submission-heading h1 {
  margin: 0;
  font-size: 22px;
}
.submission-heading .heading-actions {
  margin-left: auto;
}
.submission-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 290px;
  gap: 20px;
  align-items: start;
}
.submission-workspace {
  min-width: 0;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--surface);
}
.submission-tabs {
  display: flex;
  overflow-x: auto;
  border-bottom: 1px solid var(--border);
}
.submission-tabs button {
  padding: 12px 22px;
  border: 0;
  border-bottom: 3px solid transparent;
  border-radius: 0;
  color: var(--text);
  background: transparent;
  font: inherit;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
}
.submission-tabs button.active {
  color: var(--primary);
  border-bottom-color: var(--primary);
  background: color-mix(in srgb, var(--primary) 10%, var(--surface));
}
.submission-tabs button:hover {
  color: var(--primary);
  background: var(--surface-muted);
}
.submission-tabs button:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: -4px;
}
.submission-panel {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 18px;
}
.submission-panel > .card {
  margin: 0;
  border: 0;
  box-shadow: none;
  padding: 0;
  border-radius: 0;
}
.submission-sidebar {
  min-width: 0;
  padding: 20px;
  position: sticky;
  top: 20px;
}
.sidebar-problem {
  display: flex;
  flex-direction: column;
  gap: 6px;
  text-decoration: none;
  font-size: 17px;
}
.sidebar-problem span {
  font-size: 12px;
  color: var(--muted);
}
.sidebar-id {
  display: block;
  margin-top: 10px;
  font-size: 11px;
  color: var(--muted);
  overflow-wrap: anywhere;
}
.submission-metadata {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 18px 0;
  margin: 0;
  border-top: 1px solid var(--border);
  font-size: 13px;
}
.submission-metadata div {
  display: grid;
  grid-template-columns: 68px minmax(0, 1fr);
  gap: 12px;
}
.submission-metadata dt {
  color: var(--muted);
}
.submission-metadata dd {
  margin: 0;
  overflow-wrap: anywhere;
}
@media (max-width: 1000px) {
  .submission-layout {
    grid-template-columns: minmax(0, 1fr) 250px;
    gap: 14px;
  }
  .submission-sidebar {
    padding: 16px;
  }
}
@media (max-width: 720px) {
  .submission-layout {
    grid-template-columns: minmax(0, 1fr);
  }
  .submission-sidebar {
    position: static;
  }
  .submission-panel {
    padding: 12px;
  }
  .submission-tabs button {
    padding: 10px 16px;
  }
}

.back-link {
  padding: 0;
  border: 0;
  background: transparent;
  font: inherit;
  color: var(--primary);
  cursor: pointer;
}
.compilation-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px;
}
.compilation-status {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 13px;
  color: var(--muted);
}
.compilation-status::before {
  content: '';
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: currentColor;
}
.compilation-status[data-status='succeeded'] {
  color: light-dark(#15803d, #86efac);
}
.compilation-status[data-status='failed'] {
  color: light-dark(#be123c, #fda4af);
}
.compilation-status[data-status='compiling'] {
  color: var(--primary);
}
.revision-row {
  width: 100%;
  border: 0;
  border-bottom: 1px solid var(--border);
  border-radius: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.revision-row:hover,
.revision-row:focus-visible {
  background: var(--surface-muted);
}
.revision-open {
  margin-left: 8px;
  color: var(--primary);
}
.judge-progress {
  display: grid;
  gap: 10px;
  padding: 14px 20px;
}
.judge-progress-heading {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 8px;
}
.judge-progress progress {
  width: 100%;
  height: 8px;
  accent-color: var(--accent, #4c6ef5);
}
.judge-progress-running {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin: 0;
}

.heading-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.submission-summary {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 18px;
  padding: 18px 0;
  border: 0;
  box-shadow: none;
  border-radius: 0;
}

.submission-summary-verdict {
  display: flex;
  flex-direction: column;
  gap: 6px;
  align-items: flex-start;
}

.submission-summary-trigger {
  font-size: 12px;
}

.submission-summary-stats {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px 12px;
}

.summary-stat {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.summary-stat span {
  font-size: 12px;
  opacity: 0.7;
}

.summary-stat strong {
  font-size: 17px;
}

.summary-stat--score strong {
  color: #4c6ef5;
}

.compile-output pre {
  max-height: 240px;
  overflow: auto;
}

.history-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  border-left: 3px solid #b8860b;
}

.submission-revision-grid {
  grid-template-columns: 56px 90px 120px 1fr 150px 60px 170px 170px;
}

.answer-history details + details {
  margin-top: 16px;
}

.answer-history pre {
  max-height: 320px;
  overflow: auto;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.result-message pre {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
</style>
