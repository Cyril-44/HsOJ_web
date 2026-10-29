<script setup lang="ts">
import { downloadFile } from '../features/file/api'
import { useNotificationMessage } from '../shared/notifications/notifications'
import { formatScore } from '../shared/format/score'
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { useAuthStore } from '../features/auth/stores/auth'
import {
  submissionApi,
  subscribeSubmissionEvents,
} from '../features/submission/api'
import { latestRevision, mergeSubmission } from '../features/submission/live'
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

/**
 * 提交详情：总分/总耗时/最长耗时/最大内存/代码 + 按子任务分组的测试点列表
 * （下拉展开持久化工件详情）。实时状态走 SSE（/events）+ 5s 轮询兜底，
 * 历史修订（含重测）全部持久化可查。
 */
const route = useRoute()
const { t } = useI18n()
const auth = useAuthStore()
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
let pollTimer = 0

const revision = computed(() => submission.value?.currentRevision)
const resultsHidden = computed(
  () => submission.value?.resultVisibility === 'compile_only',
)
const contestProblemLink = ref('')
const isRunning = computed(() =>
  ['queued', 'running'].includes(revision.value?.status ?? ''),
)
/** 正在浏览的历史修订；null = 最新评测结果。 */
const viewingRevision = ref<SubmissionRevision | null>(null)
const shownRevision = computed(() => viewingRevision.value ?? revision.value)
const hasCompilationInfo = computed(
  () =>
    Boolean(shownRevision.value?.compileOutput) ||
    (shownRevision.value?.verdictCode ?? shownRevision.value?.verdict) ===
      'compile_error',
)
const compilationInfo = computed(() => {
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
  viewingRevision.value = item
  view.value = 'cases'
}
function backToLatest() {
  viewingRevision.value = null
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
  try {
    submission.value = mergeSubmission(
      submission.value,
      await submissionApi.detail(submissionId.value),
    )
    const current = submission.value
    if (
      current.contestId &&
      current.contestId !== '00000000-0000-0000-0000-000000000000'
    ) {
      void contestApi
        .detail(current.contestId)
        .then((contest) => {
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
                problemDetail.value = result.problem
              })
          }
        })
        .catch(() => undefined)
    } else if (!current.temporary)
      void problemApi
        .detail(current.problemSlug)
        .then((detail) => (problemDetail.value = detail))
        .catch(() => undefined)
    hasError.value = false
  } catch (error: unknown) {
    hasError.value = true
    errorMessage.value = getApiErrorMessage(
      error,
      t('submission.notFoundOrForbidden'),
    )
  } finally {
    isLoading.value = false
  }
}

async function refreshResult() {
  if (!submission.value) return
  try {
    const result = await submissionApi.result(submissionId.value)
    const current = submission.value
    const revision = latestRevision(current.currentRevision, result)
    submission.value = mergeSubmission(current, {
      ...current,
      currentRevision: revision,
      revisions: [revision],
    })
  } catch {
    // The detail endpoint remains authoritative when a transient result read fails.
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
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    isacting.value = false
  }
}

function actorLabel(actorId: string | undefined) {
  if (!actorId) return '—'
  if (actorId === auth.user?.id) return t('common.currentUser')
  return `${actorId.slice(0, 8)}…`
}

function subscribeEvents() {
  if (eventController?.signal.aborted) return
  eventController = new AbortController()
  return subscribeSubmissionEvents(submissionId.value, {
    signal: eventController.signal,
    onSnapshot(snapshot) {
      submission.value = mergeSubmission(submission.value, snapshot)
      eventMessage.value = new Date().toLocaleTimeString()
    },
    onConnection(connected) {
      eventMessage.value = connected
        ? new Date().toLocaleTimeString()
        : t('submission.sseFallback')
    },
  })
}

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

onMounted(async () => {
  eventController = new AbortController()
  await loadSubmission()
  if (eventController.signal.aborted) return
  void subscribeEvents()
  pollTimer = window.setInterval(() => {
    if (isRunning.value && !resultsHidden.value) void refreshResult()
    else if (resultsHidden.value) void loadSubmission()
  }, 5000)
})
onUnmounted(() => {
  eventController?.abort()
  window.clearInterval(pollTimer)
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
    <RouterLink class="back-link" to="/submissions">
      ← {{ $t('nav.submissions') }}
    </RouterLink>
    <div v-if="isLoading" class="card status-card">
      {{ $t('common.loading') }}
    </div>
    <div v-else-if="hasError" class="card status-card">
      <button class="primary" type="button" @click="loadSubmission">
        {{ $t('common.retry') }}
      </button>
    </div>
    <template v-else-if="submission">
      <div class="page-heading">
        <div>
          <p class="eyebrow mono">
            {{ submission.id }}
          </p>
          <h1>
            {{
              submission.temporary
                ? $t('temporarySubmission.label')
                : submission.problemSlug
            }}
            ·
            {{
              submission.language === 'output_only'
                ? $t('outputAnswers.title')
                : submission.language
            }}
          </h1>
        </div>
        <div class="heading-actions">
          <RouterLink
            v-if="!submission.temporary"
            class="secondary"
            :to="contestProblemLink || `/problems/${submission.problemSlug}`"
          >
            {{ $t('problem.detail') }}
          </RouterLink>
          <RouterLink
            v-if="submission.temporary"
            class="secondary"
            :to="`/submissions/temporary/new?fork=${submission.id}`"
            >{{ $t('fork.temporary') }}</RouterLink
          >
          <ReasonAction
            v-if="submission.canRejudge !== false"
            :action-label="$t('submission.rejudge')"
            :auto-reason="automaticRejudgeReason()"
            button-class="primary"
            :disabled="isacting || isRunning"
            @run="rejudge"
          />
        </div>
      </div>

      <p v-if="resultsHidden" class="card contest-result-notice" role="status">
        <strong>{{
          $t(`contest.compilation.${revision?.compilationStatus || 'pending'}`)
        }}</strong
        ><span>{{ $t('contest.resultsHidden') }}</span>
      </p>
      <p v-else-if="submission.caseFilesAvailable === false" class="muted">
        {{ $t('contest.caseFilesHidden') }}
      </p>

      <!-- 总摘要：判定 / 总分 / 总耗时 / 最长耗时 / 最大内存 -->
      <div v-if="revision && !resultsHidden" class="card submission-summary">
        <div class="submission-summary-verdict">
          <VerdictBadge
            :verdict-code="revision.verdictCode"
            :verdict="revision.verdict"
            :status="revision.status"
          />
          <span class="muted submission-summary-trigger">
            {{ triggerLabel(revision) }} · {{ formatTime(revision.createdAt) }}
          </span>
        </div>
        <div class="submission-summary-stats">
          <div class="summary-stat summary-stat--score">
            <span>{{ $t('submission.totalScore') }}</span>
            <strong>
              {{ formatScore(revision.score) }}
              <template v-if="revision.maxScore !== undefined">
                / {{ revision.maxScore }}
              </template>
              pts
            </strong>
          </div>
          <div class="summary-stat">
            <span>{{ $t('submission.totalTime') }}</span>
            <strong>{{ revision.totalTimeMs }} ms</strong>
          </div>
          <div class="summary-stat">
            <span>{{ $t('submission.maxTime') }}</span>
            <strong>{{ revision.maxTimeMs ?? 0 }} ms</strong>
          </div>
          <div class="summary-stat">
            <span>{{ $t('submission.peakMemory') }}</span>
            <strong>{{ formatMemory(revision.peakMemoryKb) }}</strong>
          </div>
        </div>
      </div>

      <div
        v-if="!resultsHidden && liveProgress"
        class="card judge-progress"
        role="status"
        aria-live="polite"
      >
        <div class="judge-progress-heading">
          <strong>{{ $t(`submission.phase.${liveProgress.phase}`) }}</strong>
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
        <p v-if="runningCases.length" class="judge-progress-running">
          {{ $t('submission.runningCases') }}
          <span v-for="item in runningCases" :key="item.caseId" class="mono"
            >#{{ item.caseNo }}</span
          >
        </p>
      </div>

      <div
        v-if="shownRevision?.message && !hasCompilationInfo"
        class="card result-message"
        role="status"
      >
        <h2>{{ $t('workspaceUpdates.diagnostic') }}</h2>
        <pre class="mono">{{ shownRevision.message }}</pre>
      </div>
      <!-- One compilation panel, including older revisions with only a message. -->
      <div v-if="hasCompilationInfo" class="card compile-output">
        <h2>{{ $t('submission.compileOutput') }}</h2>
        <TerminalOutput :text="compilationInfo.text" />
        <button
          v-if="shownRevision?.compileOutput?.fileId"
          type="button"
          class="small-button"
          @click="downloadCompileOutput"
        >
          {{ $t('drive.download') }}
        </button>
        <p v-if="compilationInfo.truncated" class="muted">
          {{ $t('submission.artifact.truncated') }}
        </p>
      </div>

      <p class="muted">
        {{ $t('submission.liveUpdate') }}：{{
          eventMessage || t('submission.connecting')
        }}
      </p>

      <!-- 历史修订浏览提示：数据可能已变，输入/答案不提供下载 -->
      <div v-if="viewingRevision" class="card history-banner" role="status">
        <span>
          {{
            $t('submission.historyBanner', {
              n: viewingRevision.revisionNo,
              time: formatTime(viewingRevision.createdAt),
            })
          }}
        </span>
        <button type="button" class="secondary" @click="backToLatest">
          {{ $t('submission.historyBack') }}
        </button>
      </div>

      <div class="tabs">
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
          :class="{ active: view === 'revisions' }"
          type="button"
          @click="view = 'revisions'"
        >
          {{ $t('submission.revisionsTab') }}
        </button>
      </div>

      <!-- 测试点：子任务分组 + 下拉详情（历史修订同样可浏览） -->
      <SubmissionCaseList
        v-if="view === 'cases' && shownRevision && !resultsHidden"
        :key="shownRevision.id"
        :cases="shownRevision.cases ?? []"
        :files-available="submission.caseFilesAvailable !== false"
        :subtask-results="shownRevision.subtaskResults"
        :problem-slug="submission.problemSlug"
        :submission-id="submission.id"
        :revision-id="shownRevision.id"
        :testdata-downloads="!viewingRevision"
      />

      <div v-else-if="view === 'source'" class="card">
        <p v-if="!submission.sourceAvailable" class="muted">
          {{
            $t('submission.sourceUnavailable', {
              permission: submission.codePermission,
            })
          }}
        </p>
        <div v-else-if="submission.answers?.length" class="answer-history">
          <details v-for="file in submission.answers" :key="file.name" open>
            <summary>{{ file.name }} · {{ file.bytes }} B</summary>
            <p v-if="file.truncated" class="muted">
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
      <div v-else-if="view === 'revisions'" class="card data-table">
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
        <div
          v-for="item in submission.revisions"
          :key="item.id"
          class="data-row submission-revision-grid"
        >
          <span class="mono">#{{ item.revisionNo }}</span>
          <span>{{ triggerLabel(item) }}</span>
          <span :title="item.requestedBy">
            {{ actorLabel(item.requestedBy) }}
          </span>
          <span class="table-note">{{ item.reason || '—' }}</span>
          <span>
            <VerdictBadge
              v-if="!resultsHidden"
              size="sm"
              :verdict-code="item.verdictCode"
              :verdict="item.verdict"
              :status="item.status"
            />
          </span>
          <span>{{ resultsHidden ? '—' : formatScore(item.score) }}</span>
          <span>{{ formatTime(item.createdAt) }}</span>
          <span>
            {{ formatTime(item.finishedAt) }}
            <button
              v-if="item.id !== revision?.id"
              type="button"
              class="small-button"
              @click="viewRevision(item)"
            >
              {{ $t('submission.viewCases') }}
            </button>
          </span>
        </div>
      </div>
    </template>
  </section>
</template>

<style scoped>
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
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
  padding: 14px 20px;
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
  display: flex;
  gap: 28px;
  flex-wrap: wrap;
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
