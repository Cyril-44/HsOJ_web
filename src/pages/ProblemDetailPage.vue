<script setup lang="ts">
import JudgeConfigInfo from '../features/problem/components/JudgeConfigInfo.vue'
import {
  notify,
  useNotificationMessage,
} from '../shared/notifications/notifications'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { problemApi } from '../features/problem/api'
import type { ProblemDetail, TranslationTask } from '../features/problem/types'
import {
  acceptancePercent,
  difficultyBadge,
  isUnratedDifficulty,
} from '../features/problem/problem-meta'
import {
  isValidTimestamp,
  resolveProblemLastModified,
} from '../features/problem/last-modified'
import { useAuthStore } from '../features/auth/stores/auth'
import StatementRenderer from '../features/problem/components/StatementRenderer.vue'
import {
  availableContents,
  selectContent,
  statementToMarkdown,
} from '../features/problem/statement'
import { copyText } from '../shared/clipboard/clipboard'
import UserIdentity from '../shared/components/UserIdentity.vue'
import { getApiErrorMessage } from '../shared/api/http'
import { useLocale } from '../shared/i18n/useLocale'
import { formatScore } from '../shared/format/score'
import { useWorkspace } from '../shared/domain/useWorkspace'
import { usePageTitle } from '../shared/navigation/usePageTitle'
import { canManageProblem } from '../features/problem/can-manage'
import { submissionApi } from '../features/submission/api'
import type { SubmissionView } from '../features/submission/types'
import { contestApi } from '../features/contest/api'
import type { ContestRules } from '../features/contest/types'
import { contestProblemPath } from '../features/contest/rules'
import ContestProblemNavigation from '../features/contest/components/ContestProblemNavigation.vue'

const route = useRoute()
const router = useRouter()
const { t } = useI18n()
const { locale } = useLocale()
const auth = useAuthStore()
const { workspacePath, teamId, isTeamWorkspace } = useWorkspace()
const contestId = computed(() => String(route.params.contestId ?? ''))
const virtualId = computed(() => String(route.params.virtualId ?? ''))
const contestLabel = computed(() => String(route.params.problemLabel ?? ''))
const inContest = computed(() => Boolean(contestId.value && contestLabel.value))
const inVirtual = computed(() =>
  Boolean(contestId.value && virtualId.value && contestLabel.value),
)
const attachmentScope = computed(() =>
  inContest.value
    ? {
        contestId: contestId.value,
        problemLabel: contestLabel.value,
        ...(virtualId.value ? { virtualId: virtualId.value } : {}),
      }
    : problem.value
      ? { slug: problem.value.slug }
      : undefined,
)
const currentContest = ref<ContestRules | null>(null)

const slug = computed(() =>
  inContest.value
    ? (problem.value?.slug ?? '')
    : String(route.params.slug ?? ''),
)
const problem = ref<ProblemDetail | null>(null)
const selectedBranch = ref(
  typeof route.query.branch === 'string' ? route.query.branch : '',
)
const isLoading = ref(true)
const hasError = ref(false)
const errorMessage = useNotificationMessage('error')

const currentRevision = computed(() => problem.value?.currentRevision)
const content = computed(() =>
  selectContent(currentRevision.value?.branches ?? [], selectedBranch.value),
)
usePageTitle(() => content.value?.title)
const availableBranches = computed(() =>
  availableContents(currentRevision.value?.branches ?? []).map(
    (item) => item.branch,
  ),
)
const isRetracted = computed(
  () =>
    problem.value?.currentRevision.state === 'retracted' ||
    Boolean(problem.value?.deletedAt),
)

/** 出题人/管理员/被授权者才显示编辑入口（后端仍是真裁决方）。 */
const canManage = computed(
  () => !inContest.value && canManageProblem(problem.value, auth.user),
)
/** 可见性人话标签：团队域/个人域的 private 不再裸展示。 */

/** 目标语言显示名：zh-CN → 简体中文，en-US → English。 */
function languageLabel(code: 'zh-CN' | 'en-US'): string {
  return code === 'zh-CN' ? t('locale.zhCN') : t('locale.enUS')
}

/** 分支同步：URL ?branch= 优先；失效时回退第一个可用分支。 */
function syncSelectedBranch() {
  if (!availableBranches.value.some((item) => item === selectedBranch.value))
    selectedBranch.value = availableBranches.value[0] ?? ''
}

const copyableMarkdown = computed(() =>
  content.value
    ? statementToMarkdown(content.value, {
        statement: t('problem.statement'),
        input: t('problem.input'),
        output: t('problem.output'),
        sampleInput: t('statement.sampleInput'),
        sampleOutput: t('statement.sampleOutput'),
        constraints: t('statement.constraints'),
      })
    : '',
)
const copyingMarkdown = ref(false)
const copiedMarkdown = ref(false)
let copiedMarkdownTimer: ReturnType<typeof setTimeout> | undefined

function resetCopiedMarkdown() {
  clearTimeout(copiedMarkdownTimer)
  copiedMarkdownTimer = undefined
  copiedMarkdown.value = false
}

async function copyBranchMarkdown() {
  const text = copyableMarkdown.value
  if (!text || copyingMarkdown.value) return
  copyingMarkdown.value = true
  try {
    const ok = await copyText(text)
    if (ok) {
      copiedMarkdown.value = true
      clearTimeout(copiedMarkdownTimer)
      copiedMarkdownTimer = setTimeout(() => {
        copiedMarkdown.value = false
        copiedMarkdownTimer = undefined
      }, 1800)
      notify(t('statement.copied'), 'success')
    } else {
      notify(t('statement.copyFailed'), 'error')
    }
  } finally {
    copyingMarkdown.value = false
  }
}

let loadGeneration = 0
async function loadProblem() {
  const run = ++loadGeneration
  isLoading.value = true
  hasError.value = false
  errorMessage.value = ''
  try {
    const [detail, contest] = inVirtual.value
      ? await Promise.all([
          contestApi
            .virtualProblem(contestId.value, virtualId.value, contestLabel.value)
            .then((result) => result.problem),
          contestApi
            .virtualDetail(contestId.value, virtualId.value)
            .then((result) => result.contest),
        ])
      : inContest.value
        ? await Promise.all([
            contestApi
              .problem(contestId.value, contestLabel.value)
              .then((result) => result.problem),
            contestApi.detail(contestId.value),
          ])
        : [await problemApi.detail(slug.value), null]
    if (run !== loadGeneration) return
    problem.value = detail
    currentContest.value = contest
    syncSelectedBranch()
    void loadSidebarData()
  } catch (error: unknown) {
    if (run !== loadGeneration) return
    hasError.value = true
    errorMessage.value = getApiErrorMessage(
      error,
      t('problem.notFoundOrForbidden'),
    )
  } finally {
    if (run === loadGeneration) isLoading.value = false
  }
}

/* ------------------------- 侧栏：我的分数与相关比赛 ------------------------- */

const mySubmissions = ref<SubmissionView[]>([])
const relatedContests = ref<ContestRules[]>([])
/** 翻译入口：只对当前可编辑题目开放。 */
const translateAvailable = computed(
  () =>
    !inContest.value &&
    canManage.value &&
    Boolean(content.value?.title.trim()) &&
    !isRetracted.value,
)
const translationOpen = ref(false)
const translationDialog = ref<HTMLDialogElement | null>(null)
let translationOpener: HTMLElement | null = null
const translationTarget = ref<'zh-CN' | 'en-US'>('en-US')
const translationSourceBranch = ref('')
const translationTasks = ref<TranslationTask[]>([])
const translationLoading = ref(false)
const translationError = ref('')
const translationSubmitting = ref(false)
let translationTimer: ReturnType<typeof setTimeout> | undefined
let translationRequest = 0
let translationEpoch = 0
let translationSlug = ''
let activeTranslationIds = new Set<string>()

const activeTranslationTasks = computed(() =>
  translationTasks.value.filter(
    (task) => task.status === 'pending' || task.status === 'running',
  ),
)

function stopTranslationPolling() {
  clearTimeout(translationTimer)
  translationTimer = undefined
  translationRequest++
}

function finishTranslationClose() {
  if (!translationOpen.value) return
  translationOpen.value = false
  translationEpoch++
  translationSubmitting.value = false
  stopTranslationPolling()
  const opener = translationOpener
  translationOpener = null
  if (opener?.isConnected) void nextTick(() => opener.focus())
}

function closeTranslation() {
  if (translationDialog.value?.open) translationDialog.value.close()
  finishTranslationClose()
}

async function refreshTranslationTasks() {
  if (!translationOpen.value || !problem.value) return
  const request = ++translationRequest
  const requestSlug = slug.value
  translationSlug = requestSlug
  translationLoading.value = translationTasks.value.length === 0
  try {
    const result = await problemApi.translationTasks(requestSlug)
    if (
      !translationOpen.value ||
      request !== translationRequest ||
      slug.value !== requestSlug
    )
      return
    const completed = result.items.some(
      (task) => activeTranslationIds.has(task.id) && task.status === 'done',
    )
    activeTranslationIds = new Set(
      result.items
        .filter(
          (task) => task.status === 'pending' || task.status === 'running',
        )
        .map((task) => task.id),
    )
    translationTasks.value = result.items
    translationError.value = ''
    if (completed) await loadProblem()
  } catch (error: unknown) {
    if (
      translationOpen.value &&
      request === translationRequest &&
      slug.value === requestSlug
    ) {
      translationError.value = getApiErrorMessage(error)
      clearTimeout(translationTimer)
      translationTimer = undefined
    }
  } finally {
    if (request === translationRequest) translationLoading.value = false
  }
  if (
    translationOpen.value &&
    translationSlug === slug.value &&
    activeTranslationTasks.value.length > 0 &&
    !translationError.value
  ) {
    clearTimeout(translationTimer)
    translationTimer = setTimeout(() => void refreshTranslationTasks(), 2000)
  }
}

function openTranslation() {
  if (!translateAvailable.value) return
  if (translationSlug && translationSlug !== slug.value)
    activeTranslationIds.clear()
  translationSlug = slug.value
  translationTarget.value =
    content.value?.language === 'zh-CN' ? 'en-US' : 'zh-CN'
  translationSourceBranch.value = selectedBranch.value
  translationEpoch++
  translationOpener =
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null
  translationOpen.value = true
  translationTasks.value = []
  translationError.value = ''
  void nextTick(() => translationDialog.value?.showModal())
  void refreshTranslationTasks()
}

async function startTranslate() {
  if (translationSubmitting.value || !problem.value || !translationOpen.value)
    return
  translationSubmitting.value = true
  const epoch = translationEpoch
  const requestSlug = slug.value
  translationError.value = ''
  try {
    const submitted = await problemApi.translate(requestSlug, {
      targetLocale: translationTarget.value,
      sourceBranch: translationSourceBranch.value,
    })
    if (translationSlug !== requestSlug || slug.value !== requestSlug) return
    if (submitted.status === 'pending' || submitted.status === 'running')
      activeTranslationIds.add(submitted.id)
    if (
      !translationOpen.value ||
      translationEpoch !== epoch ||
      slug.value !== requestSlug
    )
      return
    if (submitted.status === 'done') await loadProblem()
    await refreshTranslationTasks()
  } catch (error: unknown) {
    if (
      translationOpen.value &&
      translationEpoch === epoch &&
      slug.value === requestSlug
    )
      translationError.value = getApiErrorMessage(error)
  } finally {
    if (translationEpoch === epoch) translationSubmitting.value = false
  }
}

/** Sealed contest results omit scores; an absent score is not a zero. */
function visibleScore(submission: SubmissionView | undefined) {
  const revision = submission?.currentRevision
  if (
    !revision ||
    submission?.resultVisibility === 'compile_only' ||
    revision.resultVisibility === 'compile_only' ||
    typeof revision.score !== 'number' ||
    !Number.isFinite(revision.score)
  )
    return null
  return {
    score: revision.score,
    maxScore:
      typeof revision.maxScore === 'number' && Number.isFinite(revision.maxScore)
        ? revision.maxScore
        : undefined,
  }
}
const myBest = computed(() => {
  let best: ReturnType<typeof visibleScore> = null
  for (const item of mySubmissions.value) {
    if (item.currentRevision?.verdictCode === 'compile_error') continue
    const score = visibleScore(item)
    if (score && (!best || score.score > best.score)) best = score
  }
  return best
})
const myLatest = computed(() => visibleScore(mySubmissions.value[0]))

async function loadSidebarData() {
  if (inContest.value) {
    mySubmissions.value = []
    relatedContests.value = []
    return
  }
  const requests: Promise<unknown>[] = []
  if (auth.user) {
    requests.push(
      submissionApi
        .list({ problemSlug: slug.value, scope: 'mine', limit: 20 })
        .then((result) => {
          mySubmissions.value = result.items
        })
        .catch(() => {
          mySubmissions.value = []
        }),
    )
  } else mySubmissions.value = []
  requests.push(
    contestApi
      .list({ teamId: isTeamWorkspace.value ? teamId.value : undefined, problemSlug: slug.value, limit: 50 })
      .then((result) => {
        relatedContests.value = result.items
      })
      .catch(() => {
        relatedContests.value = []
      }),
  )
  await Promise.allSettled(requests)
}

const lastModified = computed(() => resolveProblemLastModified(problem.value))

function formatContestTime(iso: string): string {
  return new Date(iso).toLocaleDateString()
}

function formatDateTime(value: string | null) {
  return isValidTimestamp(value)
    ? new Intl.DateTimeFormat(locale.value, {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(new Date(value))
    : '—'
}

watch(availableBranches, syncSelectedBranch, { flush: 'sync' })
// 选中分支写入 URL（?branch=），可分享/刷新定位；默认分支不写保持干净。
watch(selectedBranch, (branch) => {
  const query = { ...route.query }
  if (branch && branch !== availableBranches.value[0]) query.branch = branch
  else delete query.branch
  void router.replace({ query })
})
watch([selectedBranch, slug], resetCopiedMarkdown)
watch(
  [() => route.params.slug, contestId, virtualId, contestLabel],
  (next, previous) => {
  if (next.join('|') !== previous.join('|')) {
    activeTranslationIds.clear()
    translationSlug = ''
    closeTranslation()
  }
  void loadProblem()
})
onMounted(loadProblem)
onBeforeUnmount(() => {
  resetCopiedMarkdown()
  closeTranslation()
})
</script>

<template>
  <section class="page">
    <template v-if="isLoading" />
    <div v-else-if="hasError" class="card status-card">
      <button class="primary" type="button" @click="loadProblem">
        {{ $t('common.retry') }}
      </button>
    </div>

    <template v-else-if="problem">
      <div class="page-heading">
        <div>
          <h1 class="problem-title">
            <JudgeConfigInfo
              variant="fileIO"
              :type="problem.currentRevision.typeCode"
              :config="problem.currentRevision.typeConfig ?? {}"
            />
            <JudgeConfigInfo
              :type="problem.currentRevision.typeCode"
              :config="problem.currentRevision.typeConfig ?? {}"
            />
            <span class="problem-title-text"
              >{{ content?.title ?? problem.slug }}
            </span>
          </h1>
        </div>
      </div>

      <!-- 左侧题面与右侧操作、信息栏 -->
      <div class="problem-detail-layout">
        <div class="problem-detail-main">
          <article class="card problem-detail">
            <StatementRenderer
              v-if="content"
              :key="content.branch"
              :content="content"
              :attachment-scope="attachmentScope"
            >
              <template #header-actions>
                <div class="statement-header-actions">
                  <button
                    v-if="copyableMarkdown"
                    type="button"
                    class="statement-copy-markdown"
                    :class="{ 'is-copied': copiedMarkdown }"
                    :disabled="copyingMarkdown"
                    @click="copyBranchMarkdown"
                  >
                    <svg
                      v-if="copiedMarkdown"
                      viewBox="0 0 24 24"
                      aria-hidden="true"
                    >
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                    <svg
                      v-else
                      viewBox="0 0 24 24"
                      aria-hidden="true"
                    >
                      <rect x="9" y="9" width="13" height="13" rx="2" />
                      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                    </svg>
                    <span>{{
                      copiedMarkdown
                        ? $t('sourceCopy.copiedShort')
                        : $t('statement.copyMarkdown')
                    }}</span>
                  </button>
                  <select
                    v-model="selectedBranch"
                    class="branch-select"
                    :aria-label="$t('problem.branch')"
                    :title="selectedBranch"
                  >
                    <option
                      v-for="item in availableBranches"
                      :key="item"
                      :value="item"
                    >
                      {{ item }}
                    </option>
                  </select>
                </div>
              </template>
            </StatementRenderer>
          </article>
        </div>

        <aside class="problem-sidebar">
          <ContestProblemNavigation
            v-if="inContest && currentContest"
            :contest="currentContest"
            :active-label="contestLabel"
            :virtual-id="virtualId || undefined"
            :path="workspacePath"
          />
          <section v-if="inContest" class="card side-info">
            <h2>{{ contestLabel }} · {{ $t('contest.inContestSubmit') }}</h2>
            <dl class="side-info-list">
              <div>
                <dt>{{ $t('problem.timeLimit') }}</dt>
                <dd>{{ problem.currentRevision.timeLimitMs }} ms</dd>
              </div>
              <div>
                <dt>{{ $t('problem.memoryLimit') }}</dt>
                <dd>
                  {{ Math.round(problem.currentRevision.memoryLimitKb / 1024) }}
                  MiB
                </dd>
              </div>
            </dl>
            <p class="muted">{{ $t('contest.caseFilesHidden') }}</p>
          </section>
          <!-- 上：操作按钮（LOJ 风格：整块连续、行间细分隔线、图标+文字左对齐） -->
          <nav class="card side-actions" :aria-label="$t('common.actions')">
            <RouterLink
              class="side-action side-action--primary side-action--submit"
              :to="
                workspacePath(
                  inContest
                    ? contestProblemPath(
                        contestId,
                        contestLabel,
                        true,
                        virtualId,
                      )
                    : `/problems/${problem.slug}/submit`,
                )
              "
            >
              {{ $t('problem.solve') }}
            </RouterLink>
            <RouterLink
              v-if="!inContest"
              class="side-action side-action--submissions"
              :to="workspacePath(`/problems/${problem.slug}/submissions`)"
            >
              {{ $t('problem.submissions') }}
            </RouterLink>
            <RouterLink
              v-if="!inContest"
              class="side-action side-action--ide"
              :to="workspacePath(`/problems/${problem.slug}/ide`)"
            >
              {{ $t('ide.title') }}
            </RouterLink>
            <RouterLink
              v-if="inVirtual"
              class="side-action side-action--discussion"
              :to="`/problems/${encodeURIComponent(problem.slug)}`"
            >
              {{ $t('contest.virtual.mainBankLink') }}
            </RouterLink>
            <RouterLink
              v-if="!inContest"
              class="side-action side-action--discussion"
              :to="{ path: workspacePath('/discussions'), query: { problem: problem.slug } }"
            >
              {{ $t('discussion.title') }}
            </RouterLink>
            <RouterLink
              v-if="canManage"
              class="side-action side-action--edit"
              :to="workspacePath(`/problems/${problem.slug}/edit`)"
            >
              {{ $t('common.edit') }}
            </RouterLink>
            <button
              v-if="translateAvailable"
              type="button"
              class="side-action side-action--translate"
              @click="openTranslation"
            >
              {{ $t('translation.open') }}
            </button>
          </nav>

          <!-- 下：题目信息 -->
          <section v-if="!inContest" class="card side-info">
            <h2>{{ $t('problem.info.title') }}</h2>
            <dl class="side-info-list">
              <div>
                <dt>{{ $t('problem.state') }}</dt>
                <dd>
                  <span
                    v-if="problem.myStatus"
                    class="side-status"
                    :class="`side-status--${problem.myStatus}`"
                    >{{ $t(`problem.myStatus.${problem.myStatus}`) }}</span
                  >
                  <span v-else class="muted">{{
                    $t('problem.info.notSubmitted')
                  }}</span>
                </dd>
              </div>
              <div>
                <dt>{{ $t('problem.difficulty') }}</dt>
                <dd>
                  <span
                    v-if="!isUnratedDifficulty(problem.difficulty)"
                    class="difficulty-badge"
                    >{{ difficultyBadge(problem.difficulty) }}</span
                  >
                  <span v-else class="muted">{{
                    $t('problem.difficultyUnrated')
                  }}</span>
                </dd>
              </div>
              <div>
                <dt>{{ $t('problem.timeLimit') }}</dt>
                <dd>{{ problem.currentRevision.timeLimitMs }} ms</dd>
              </div>
              <div>
                <dt>{{ $t('problem.memoryLimit') }}</dt>
                <dd>
                  {{ Math.round(problem.currentRevision.memoryLimitKb / 1024) }}
                  MiB
                </dd>
              </div>
              <div>
                <dt>{{ $t('problem.stats.acceptanceRate') }}</dt>
                <dd>
                  {{ acceptancePercent(problem.stats) }}
                  <span v-if="problem.stats" class="muted side-info-note">
                    {{ problem.stats.acceptedCount }}/{{
                      problem.stats.submissionCount
                    }}
                  </span>
                </dd>
              </div>
              <div>
                <dt>{{ $t('problem.statistics.title') }}</dt>
                <dd>
                  <RouterLink
                    class="side-stats-link"
                    :to="workspacePath(`/problems/${problem.slug}/statistics`)"
                  >
                    {{ $t('problem.statistics.view') }} →
                  </RouterLink>
                </dd>
              </div>
              <div>
                <dt>{{ $t('problem.stats.submissions') }}</dt>
                <dd>{{ problem.stats?.submissionCount ?? '—' }}</dd>
              </div>
              <div>
                <dt>{{ $t('problem.info.myBest') }}</dt>
                <dd>
                  <template v-if="myBest">
                    {{ formatScore(myBest.score) }}
                    <span
                      v-if="myBest.maxScore !== undefined"
                      class="muted side-info-note"
                      >/ {{ formatScore(myBest.maxScore) }}</span
                    >
                  </template>
                  <span v-else class="muted">—</span>
                </dd>
              </div>
              <div>
                <dt>{{ $t('problem.info.myLatest') }}</dt>
                <dd>
                  <template v-if="myLatest">
                    {{ formatScore(myLatest.score) }}
                    <span
                      v-if="myLatest.maxScore !== undefined"
                      class="muted side-info-note"
                      >/ {{ formatScore(myLatest.maxScore) }}</span
                    >
                  </template>
                  <span v-else class="muted">—</span>
                </dd>
              </div>
              <div></div>
              <div>
                <dt>{{ $t('problem.updatedAt') }}</dt>
                <dd>{{ formatDateTime(problem.updatedAt) }}</dd>
              </div>
              <div v-if="lastModified">
                <dt>{{ $t('translation.metaUpdatedBy') }}</dt>
                <dd>
                  <UserIdentity
                    class="meta-actor"
                    :user-id="lastModified.userId"
                    compact
                  />
                  <span v-if="lastModified.at" class="muted side-info-note">
                    {{ formatDateTime(lastModified.at) }}
                  </span>
                </dd>
              </div>
            </dl>
          </section>

          <!-- 相关比赛：包含本题的比赛（本域第一页内匹配） -->
          <section v-if="!inContest" class="card side-info">
            <h2>{{ $t('problem.info.contests') }}</h2>
            <p v-if="relatedContests.length === 0" class="muted">
              {{ $t('problem.info.noContests') }}
            </p>
            <ul v-else class="side-contest-list">
              <li v-for="contest in relatedContests" :key="contest.id">
                <RouterLink :to="workspacePath(`/contests/${contest.id}`)">
                  {{ contest.name }}
                </RouterLink>
                <span class="muted side-info-note">
                  {{ formatContestTime(contest.startsAt) }}
                </span>
              </li>
            </ul>
          </section>
        </aside>
      </div>
    </template>
  </section>
  <dialog
    v-if="translationOpen"
    ref="translationDialog"
    class="card translation-modal"
    :aria-label="$t('translation.title')"
    @close="finishTranslationClose"
    @click.self="closeTranslation"
  >
    <header class="translation-modal__header">
      <h2>{{ $t('translation.title') }}</h2>
      <button
        class="icon-button"
        type="button"
        :aria-label="$t('common.close')"
        @click="closeTranslation"
      >
        ×
      </button>
    </header>
    <label class="translation-field">
      <span>{{ $t('translation.sourceBranch') }}</span>
      <select v-model="translationSourceBranch">
        <option
          v-for="branch in availableBranches"
          :key="branch"
          :value="branch"
        >
          {{ branch }}
        </option>
      </select>
    </label>
    <label class="translation-field">
      <span>{{ $t('translation.targetLanguage') }}</span>
      <select v-model="translationTarget">
        <option value="zh-CN">{{ languageLabel('zh-CN') }}</option>
        <option value="en-US">{{ languageLabel('en-US') }}</option>
      </select>
    </label>
    <button
      class="primary"
      type="button"
      :disabled="translationSubmitting"
      @click="startTranslate"
    >
      {{
        translationSubmitting
          ? $t('translation.submitting')
          : $t('translation.submit')
      }}
    </button>
    <p v-if="translationError" class="translation-error" role="alert">
      {{ translationError }}
    </p>
    <p v-else-if="translationLoading" class="muted">
      {{ $t('common.loading') }}
    </p>
    <p v-else-if="!translationTasks.length" class="muted">
      {{ $t('translation.empty') }}
    </p>
    <ul v-else class="translation-task-list" aria-live="polite">
      <li v-for="task in translationTasks" :key="task.id">
        <span
          >{{ languageLabel(task.targetLocale) }} ·
          {{ task.sourceBranch || '—' }}</span
        >
        <span v-if="task.status === 'pending'">{{
          $t('translation.queuedAt', { n: task.queuePosition || 1 })
        }}</span>
        <span v-else-if="task.status === 'running'">{{
          $t('translation.running')
        }}</span>
        <span v-else-if="task.status === 'done'">{{
          $t('translation.done')
        }}</span>
        <span v-else>{{
          $t('translation.failed', {
            error: task.error || $t('translation.failedUnknown'),
          })
        }}</span>
      </li>
    </ul>
    <button
      class="secondary"
      type="button"
      :disabled="translationLoading"
      @click="refreshTranslationTasks"
    >
      {{ $t('translation.refresh') }}
    </button>
  </dialog>
</template>

<style scoped>
.problem-title {
  display: flex;
  align-items: baseline;
  gap: 10px;
}
.problem-title-text {
  min-width: 0;
  overflow-wrap: anywhere;
}
.problem-detail-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 300px;
  gap: 16px;
  align-items: start;
}
.problem-detail-main {
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.problem-detail {
  margin-top: 0;
}
.statement-header-actions {
  display: inline-flex;
  flex: 0 1 auto;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  min-width: 0;
}
.statement-copy-markdown {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 10px;
  border: 1px solid var(--border);
  border-radius: 4px;
  background: var(--surface-raised);
  color: var(--text);
  font: inherit;
  font-size: 0.82rem;
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
  transition:
    border-color 0.15s ease,
    background-color 0.15s ease,
    color 0.15s ease;
}
.statement-copy-markdown:hover:not(:disabled) {
  border-color: var(--primary);
  background: var(--surface-muted);
}
.statement-copy-markdown:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: 2px;
}
.statement-copy-markdown:disabled {
  opacity: 0.55;
  cursor: default;
}
.statement-copy-markdown svg {
  width: 14px;
  height: 14px;
  flex: none;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.statement-copy-markdown.is-copied {
  border-color: light-dark(#16a34a, #4ade80);
  color: light-dark(#16a34a, #4ade80);
}
.branch-select {
  flex: 0 1 auto;
  width: auto;
  min-width: 0;
  max-width: min(9rem, 100%);
  height: 28px;
  padding: 3px 8px;
  border-radius: 4px;
  font-size: 0.82rem;
  line-height: 1.2;
  text-overflow: ellipsis;
}
.problem-sidebar {
  display: flex;
  flex-direction: column;
  gap: 12px;
  position: sticky;
  top: calc(var(--topbar-height, 56px) + 16px);
}

/* LOJ 风格侧栏操作区：整块连续，行间仅细分隔线，图标+文字左对齐 */
.side-actions.card {
  display: flex;
  flex-direction: column;
  padding: 0;
  overflow: hidden;
}
.side-actions > * + * {
  border-top: 1px solid var(--border);
}

/* 行基础样式 */
.side-action,
.side-actions :deep(.side-action) {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  box-sizing: border-box;
  padding: 11px 14px;
  border: 0;
  border-radius: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 0.92rem;
  font-weight: 600;
  text-align: left;
  text-decoration: none;
  cursor: pointer;
  transition:
    background 0.15s,
    color 0.15s;
}
.side-action:hover:not(:disabled),
.side-actions :deep(.side-action:hover:not(:disabled)) {
  background: var(--surface-muted);
  color: inherit;
}
.side-action:disabled,
.side-actions :deep(.side-action:disabled) {
  opacity: 0.55;
  cursor: default;
}

/* 行图标：线性 SVG 以 currentColor 着色（mask），主题自适应 */
.side-action::before,
.side-actions :deep(.side-action)::before {
  content: '';
  width: 16px;
  height: 16px;
  flex: none;
  background: currentColor;
  -webkit-mask: var(--icon) center / contain no-repeat;
  mask: var(--icon) center / contain no-repeat;
}
.side-action--submit,
.side-actions :deep(.side-action--submit) {
  --icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cline x1='22' y1='2' x2='11' y2='13'/%3E%3Cpolygon points='22 2 15 22 11 13 2 9 22 2'/%3E%3C/svg%3E");
}
.side-action--submissions,
.side-actions :deep(.side-action--submissions) {
  --icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cline x1='8' y1='6' x2='21' y2='6'/%3E%3Cline x1='8' y1='12' x2='21' y2='12'/%3E%3Cline x1='8' y1='18' x2='21' y2='18'/%3E%3Cline x1='3' y1='6' x2='3.01' y2='6'/%3E%3Cline x1='3' y1='12' x2='3.01' y2='12'/%3E%3Cline x1='3' y1='18' x2='3.01' y2='18'/%3E%3C/svg%3E");
}
.side-action--discussion,
.side-actions :deep(.side-action--discussion) {
  --icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8v.5z'/%3E%3C/svg%3E");
}
/* 翻译：地球 + 双语对调箭头 */
.side-action--translate,
.side-actions :deep(.side-action--translate) {
  --icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M5 8l6 6'/%3E%3Cpath d='M4 14l6-6 2-3'/%3E%3Cpath d='M2 5h12'/%3E%3Cpath d='M7 4h1'/%3E%3Cpath d='M22 22l-5-10-5 10'/%3E%3Cline x1='14' y1='18' x2='20' y2='18'/%3E%3C/svg%3E");
}
.side-action--ide,
.side-actions :deep(.side-action--ide) {
  --icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolyline points='4 17 10 11 4 5'/%3E%3Cline x1='12' y1='19' x2='20' y2='19'/%3E%3C/svg%3E");
}
.side-action--edit,
.side-actions :deep(.side-action--edit) {
  --icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z'/%3E%3C/svg%3E");
}
.side-action--testdata,
.side-actions :deep(.side-action--testdata) {
  --icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cellipse cx='12' cy='5' rx='9' ry='3'/%3E%3Cpath d='M21 12c0 1.66-4 3-9 3s-9-1.34-9-3'/%3E%3Cpath d='M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5'/%3E%3C/svg%3E");
}
.side-action--grants,
.side-actions :deep(.side-action--grants) {
  --icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z'/%3E%3C/svg%3E");
}
.side-action--retract,
.side-actions :deep(.side-action--retract) {
  --icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolyline points='3 6 5 6 21 6'/%3E%3Cpath d='M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2'/%3E%3C/svg%3E");
}
.side-action--restore,
.side-actions :deep(.side-action--restore) {
  --icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolyline points='1 4 1 10 7 10'/%3E%3Cpath d='M3.51 15a9 9 0 1 0 2.13-9.36L1 10'/%3E%3C/svg%3E");
}
.side-action--expose,
.side-actions :deep(.side-action--expose) {
  --icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Ccircle cx='12' cy='12' r='10'/%3E%3Cline x1='2' y1='12' x2='22' y2='12'/%3E%3Cpath d='M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z'/%3E%3C/svg%3E");
}

/* 首行主操作：主题色实底 */
.side-action--primary,
.side-actions :deep(.side-action--primary) {
  background: var(--primary);
  color: white;
}
.side-action--primary:hover:not(:disabled),
.side-actions :deep(.side-action--primary:hover:not(:disabled)) {
  background: color-mix(in srgb, var(--primary) 88%, black);
  color: white;
}

/* 危险行：红字扁平，不做描边按钮 */
.side-action--danger,
.side-actions :deep(.side-action--danger) {
  color: #e5484d;
}
.side-action--danger:hover:not(:disabled),
.side-actions :deep(.side-action--danger:hover:not(:disabled)) {
  background: color-mix(in srgb, #e5484d 10%, transparent);
  color: #e5484d;
}

/* ReasonAction（撤回/恢复/公开化）融入整块：主按钮成行、caret 窄且无框 */
.side-actions :deep(.reason-action) {
  display: flex;
  width: 100%;
}
.side-actions :deep(.split-button-group) {
  display: flex;
  width: 100%;
}
.side-actions :deep(.split-button-group > .side-action) {
  flex: 1 1 auto;
  min-width: 0;
}
.side-actions :deep(.split-button-group > .reason-caret) {
  flex: 0 0 30px;
  border: 0;
  border-left: 1px solid var(--border);
  border-radius: 0;
  background: transparent;
  min-width: 0;
  padding-inline: 0;
}
.side-actions :deep(.split-button-group > .reason-caret:hover:not(:disabled)) {
  background: var(--surface-muted);
}
.side-actions :deep(.split-button-group > .reason-caret)::before {
  display: none;
}
.side-action--primary {
  border-color: var(--primary);
  background: var(--primary);
  color: white;
}
.side-action--primary:hover {
  background: color-mix(in srgb, var(--primary) 84%, white);
  color: white;
}
.side-action--danger {
  color: #e5484d;
}
.side-action--danger:hover {
  border-color: #e5484d;
  color: #e5484d;
  background: color-mix(in srgb, #e5484d 8%, transparent);
}

/* 信息卡片：标签-值两列 */
.side-info {
  padding: 14px 16px;
}
.side-info h2 {
  margin: 0 0 10px;
  font-size: 0.95rem;
}
.side-info-list {
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.side-info-list > div {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
}
.side-info-list dt {
  color: var(--muted);
  font-size: 0.84rem;
  flex: none;
}
.side-info-list dd {
  margin: 0;
  font-weight: 650;
  font-size: 0.9rem;
  text-align: right;
  min-width: 0;
}
.side-info-note {
  font-weight: 500;
  font-size: 0.8rem;
}
.side-status {
  padding: 1px 10px;
  border-radius: 999px;
  font-size: 0.8rem;
}
.side-status--solved {
  color: #2f9e6e;
  background: color-mix(in srgb, #2f9e6e 12%, transparent);
}
.side-status--attempted {
  color: #e5484d;
  background: color-mix(in srgb, #e5484d 10%, transparent);
}
.side-contest-list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.side-contest-list li {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.side-contest-list a {
  color: var(--primary);
  text-decoration: none;
  font-weight: 600;
  font-size: 0.9rem;
}
.side-contest-list a:hover {
  text-decoration: underline;
}

.translate-row + .translate-row {
  margin-top: 8px;
}
.translate-row .small-button {
  width: 100%;
}
.translation-status {
  font-size: 0.82rem;
}
.meta-actor {
  color: var(--primary);
  text-decoration: none;
}
.meta-actor:hover {
  text-decoration: underline;
}
.side-stats-link {
  color: var(--primary);
  font-weight: 600;
  text-decoration: none;
}
.side-stats-link:hover {
  text-decoration: underline;
}
@media (max-width: 960px) {
  .problem-detail-layout {
    grid-template-columns: 1fr;
  }
  .problem-sidebar {
    position: static;
    order: -1;
  }
}
.translation-modal {
  width: min(100%, 34rem);
  max-height: min(85vh, 46rem);
  overflow: auto;
  padding: 1.25rem;
  display: grid;
  gap: 1rem;
  margin: auto;
  border: 1px solid var(--border);
  border-radius: 12px;
  background: var(--surface);
  color: var(--text);
  box-shadow: 0 18px 44px #0005;
}
.translation-modal::backdrop {
  background: rgb(0 0 0 / 55%);
}
.translation-modal__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.translation-modal__header h2 {
  margin: 0;
}
.translation-field {
  display: grid;
  gap: 0.4rem;
}
.translation-field select {
  min-height: 2.5rem;
  padding: 0.5rem;
  border: 1px solid var(--border);
  border-radius: 0.5rem;
  background: var(--surface);
  color: var(--text);
}
.translation-task-list {
  display: grid;
  gap: 0.6rem;
  padding: 0;
  margin: 0;
  list-style: none;
}
.translation-task-list li {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 0.5rem;
  padding: 0.7rem;
  border-radius: 0.5rem;
  background: var(--surface-muted);
}
.translation-error {
  color: var(--danger, #c33);
}
</style>
