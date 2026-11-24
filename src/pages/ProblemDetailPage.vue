<script setup lang="ts">
import JudgeConfigInfo from '../features/problem/components/JudgeConfigInfo.vue'
import { notify, useNotificationMessage } from '../shared/notifications/notifications'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { problemApi } from '../features/problem/api'
import type { ProblemDetail, TranslationTask } from '../features/problem/types'
import {
  acceptancePercent,
  difficultyBadge,
  isUnratedDifficulty,
} from '../features/problem/problem-meta'
import { useAuthStore } from '../features/auth/stores/auth'
import StatementRenderer from '../features/problem/components/StatementRenderer.vue'
import {
  availableContents,
  selectContent,
  statementToMarkdown,
} from '../features/problem/statement'
import { copyText } from '../shared/clipboard/clipboard'
import { useUserNames } from '../shared/user-names/useUserNames'
import { createIdempotencyKey, getApiErrorMessage } from '../shared/api/http'
import { validateSlug } from '../shared/forms/validation'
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
const contestLabel = computed(() => String(route.params.problemLabel ?? ''))
const inContest = computed(() => Boolean(contestId.value && contestLabel.value))
const attachmentScope = computed(() =>
  inContest.value
    ? { contestId: contestId.value, problemLabel: contestLabel.value }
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
const forking = ref(false)
const forkDialog = ref<HTMLDialogElement | null>(null)
const forkSlug = ref('')
const forkError = ref('')
let forkSource = '',
  forkKey = ''
function openFork() {
  forkSlug.value = ''
  forkError.value = ''
  forkDialog.value?.showModal()
}
async function forkProblem() {
  if (!problem.value || forking.value) return
  const target = forkSlug.value.trim()
  forkError.value = validateSlug(target) ?? ''
  if (forkError.value) return
  const location = route.fullPath
  const source = `${problem.value.slug}:${problem.value.currentRevision.id}:${target}`
  if (source !== forkSource) {
    forkSource = source
    forkKey = createIdempotencyKey()
  }
  forking.value = true
  try {
    const copy = await problemApi.fork(
      problem.value.slug,
      problem.value.currentRevision.id,
      target,
      forkKey,
    )
    if (route.fullPath !== location) return
    forkDialog.value?.close()
    await router.push(workspacePath(`/problems/${copy.slug}/edit`))
  } catch (cause) {
    if (route.fullPath !== location) return
    forkError.value = getApiErrorMessage(cause)
  } finally {
    forking.value = false
  }
}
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
    const [detail, contest] = inContest.value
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
/**
 * 可翻译目标语言：两个系统语言始终可选——重译已有语言、甚至同语言润色
 * 都允许，全部交给 LLM 处理；源 = 当前打开的分支。
 */
const translateTargets = computed<('zh-CN' | 'en-US')[]>(() => {
  const source = content.value
  if (inContest.value || !canManage.value) return []
  return source && source.title.trim() ? ['zh-CN', 'en-US'] : []
})
const isTranslating = ref(false)
const translateError = useNotificationMessage('error')
const translateOk = useNotificationMessage('success')
/**
 * 发起翻译：源分支 = 当前打开的分支，目标语言任意（含同语言润色）。
 * 任务后台执行：2s 轮询直至 done/failed；done 后刷新详情。
 */
async function startTranslate(targetLocale: string) {
  if (isTranslating.value || !problem.value) return
  isTranslating.value = true
  translateError.value = ''
  try {
    const task = await problemApi.translate(slug.value, {
      targetLocale,
      sourceBranch: selectedBranch.value,
    })
    translateOk.value = t('translation.queued')
    await pollTask(task.id)
  } catch (error: unknown) {
    translateError.value = getApiErrorMessage(error)
  } finally {
    isTranslating.value = false
  }
}

async function pollTask(taskId: string) {
  for (;;) {
    await new Promise((resolve) => setTimeout(resolve, 2000))
    let task: TranslationTask
    try {
      task = await problemApi.translateTask(taskId)
    } catch (error: unknown) {
      translateError.value = getApiErrorMessage(error)
      return
    }
    if (task.status === 'done') {
      translateOk.value = t('translation.done')
      await loadProblem()
      return
    }
    if (task.status === 'failed') {
      translateError.value = t('translation.failed', {
        error: task.error || t('translation.failedUnknown'),
      })
      return
    }
    if (task.status === 'pending' && task.queuePosition) {
      translateOk.value = t('translation.queuedAt', { n: task.queuePosition })
    }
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

function formatContestTime(iso: string): string {
  return new Date(iso).toLocaleDateString()
}

/** 操作主体：解析为显示名（缓存），自己显示"我"，未解析显示截断 id。 */
const { names: userNames, resolve: resolveUserName } = useUserNames()
function actorLabel(actorId: string | undefined): string {
  if (!actorId || actorId === '00000000-0000-0000-0000-000000000000') return '—'
  if (actorId === auth.user?.id) return t('common.currentUser')
  return userNames.value.get(actorId) ?? `${actorId.slice(0, 8)}…`
}
watch(
  () => problem.value?.metaUpdatedBy,
  (actor) => resolveUserName(actor),
)

function formatDateTime(value: string | null) {
  return value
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
watch([() => route.params.slug, contestId, contestLabel], loadProblem)
onMounted(loadProblem)
onBeforeUnmount(resetCopiedMarkdown)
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
              </template>
            </StatementRenderer>
          </article>
        </div>

        <aside class="problem-sidebar">
          <ContestProblemNavigation
            v-if="inContest && currentContest"
            :contest="currentContest"
            :active-label="contestLabel"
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
                    ? contestProblemPath(contestId, contestLabel, true)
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
              v-if="!inContest"
              class="side-action side-action--discussion"
              :to="{ path: workspacePath('/discussions'), query: { problem: problem.slug } }"
            >
              {{ $t('discussion.title') }}
            </RouterLink>
            <button
              v-if="copyableMarkdown"
              type="button"
              class="side-action side-action--copy-markdown"
              :class="{ 'is-copied': copiedMarkdown }"
              :disabled="copyingMarkdown"
              @click="copyBranchMarkdown"
            >
              {{
                copiedMarkdown
                  ? $t('sourceCopy.copiedShort')
                  : $t('statement.copyMarkdown')
              }}
            </button>
            <RouterLink
              v-if="canManage"
              class="side-action side-action--edit"
              :to="workspacePath(`/problems/${problem.slug}/edit`)"
            >
              {{ $t('common.edit') }}
            </RouterLink>
            <button
              v-if="canManage && !isRetracted"
              type="button"
              class="side-action side-action--fork"
              :disabled="forking"
              @click="openFork"
            >
              {{ forking ? $t('fork.copying') : $t('fork.problem') }}
            </button>
            <!-- 翻译并入操作板块：方向由题目现状决定（补缺语言），双语言齐全时隐藏。 -->
            <button
              v-for="target in translateTargets"
              v-show="auth.user && !isRetracted"
              :key="target"
              type="button"
              class="side-action side-action--translate"
              :disabled="isTranslating"
              @click="startTranslate(target)"
            >
              {{
                isTranslating
                  ? $t('translation.running')
                  : $t('translation.toBranch', {
                      language: languageLabel(target),
                    })
              }}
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
              <div v-if="problem.metaUpdatedBy">
                <dt>{{ $t('translation.metaUpdatedBy') }}</dt>
                <dd>
                  <RouterLink
                    class="meta-actor"
                    :to="`/users/${problem.metaUpdatedBy}/profile`"
                  >
                    {{ actorLabel(problem.metaUpdatedBy) }}
                  </RouterLink>
                  <span class="muted side-info-note">
                    {{ formatDateTime(problem.metaUpdatedAt ?? null) }}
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
    <dialog
      ref="forkDialog"
      class="problem-fork-dialog"
      :aria-label="$t('fork.problem')"
      @cancel="forking && $event.preventDefault()"
    >
      <form novalidate @submit.prevent="forkProblem">
        <h2>{{ $t('fork.problem') }}</h2>
        <label for="fork-target-slug">{{ $t('fork.slug') }}</label>
        <input
          id="fork-target-slug"
          v-model="forkSlug"
          autofocus
          maxlength="128"
          autocapitalize="off"
          spellcheck="false"
          :placeholder="`${slug.slice(0, 110)}_copy`"
          :disabled="forking"
          :aria-invalid="Boolean(forkError)"
          :aria-describedby="forkError ? 'fork-slug-error' : undefined"
          @input="forkError = ''"
        />
        <p
          v-if="forkError"
          id="fork-slug-error"
          class="error-text"
          role="alert"
        >
          {{ forkError }}
        </p>
        <div class="fork-dialog-actions">
          <button
            type="button"
            class="secondary"
            :disabled="forking"
            @click="forkDialog?.close()"
          >
            {{ $t('common.cancel') }}
          </button>
          <button type="submit" class="primary" :disabled="forking">
            {{ forking ? $t('fork.copying') : $t('fork.problem') }}
          </button>
        </div>
      </form>
    </dialog>
  </section>
</template>

<style scoped>
.problem-fork-dialog {
  width: min(420px, calc(100vw - 32px));
  padding: 24px;
  border: 1px solid var(--border);
  border-radius: 12px;
  background: var(--surface);
  color: var(--text);
  box-shadow: 0 18px 44px #0005;
}
.problem-fork-dialog::backdrop {
  background: rgb(0 0 0 / 60%);
}
.problem-fork-dialog form {
  display: grid;
  gap: 12px;
}
.problem-fork-dialog h2,
.problem-fork-dialog p {
  margin: 0;
}
.problem-fork-dialog input[aria-invalid='true'] {
  border-color: var(--danger, #ef4444);
}
.fork-dialog-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 8px;
}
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
.branch-select {
  flex: 0 1 auto;
  width: auto;
  min-width: 0;
  max-width: min(9rem, 45%);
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
.side-action--fork,
.side-actions :deep(.side-action--fork) {
  --icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Ccircle cx='12' cy='18' r='3'/%3E%3Ccircle cx='6' cy='6' r='3'/%3E%3Ccircle cx='18' cy='6' r='3'/%3E%3Cpath d='M18 9v2c0 .6-.4 1-1 1H7c-.6 0-1-.4-1-1V9'/%3E%3Cpath d='M12 12v3'/%3E%3C/svg%3E");
}
.side-action--copy-markdown,
.side-actions :deep(.side-action--copy-markdown) {
  --icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Crect x='9' y='9' width='13' height='13' rx='2'/%3E%3Cpath d='M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1'/%3E%3C/svg%3E");
}
.side-action--copy-markdown.is-copied,
.side-actions :deep(.side-action--copy-markdown.is-copied) {
  color: #16a34a;
  --icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolyline points='20 6 9 17 4 12'/%3E%3C/svg%3E");
}
:root[data-theme='dark'] .side-action--copy-markdown.is-copied,
:root[data-theme='dark'] .side-actions :deep(.side-action--copy-markdown.is-copied) {
  color: #4ade80;
}
@media (prefers-color-scheme: dark) {
  :root:not([data-theme='light']) .side-action--copy-markdown.is-copied,
  :root:not([data-theme='light'])
    .side-actions :deep(.side-action--copy-markdown.is-copied) {
    color: #4ade80;
  }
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
@media (max-width: 960px) {
  .problem-detail-layout {
    grid-template-columns: 1fr;
  }
  .problem-sidebar {
    position: static;
    order: -1;
  }
}
</style>
