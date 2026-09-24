<script setup lang="ts">
import JudgeConfigNotice from '../features/problem/components/JudgeConfigNotice.vue'
import { useNotificationMessage } from '../shared/notifications/notifications'
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { problemApi } from '../features/problem/api'
import type {
  ProblemDetail,
  ProblemRevision,
  TranslationTask,
} from '../features/problem/types'
import {
  acceptancePercent,
  difficultyBadge,
  isUnratedDifficulty,
} from '../features/problem/problem-meta'
import { useAuthStore } from '../features/auth/stores/auth'
import StatementRenderer from '../features/problem/components/StatementRenderer.vue'
import { availableContents, selectContent } from '../features/problem/statement'
import ReasonAction from '../shared/components/ReasonAction.vue'
import ConfirmDialog from '../shared/components/ConfirmDialog.vue'
import { useUserNames } from '../shared/user-names/useUserNames'
import { getApiErrorMessage } from '../shared/api/http'
import { useLocale } from '../shared/i18n/useLocale'
import { useDomain } from '../shared/domain/useDomain'
import { problemVisibilityLabelKey } from '../shared/domain/object-visibility'
import { GLOBAL_DOMAIN_ID } from '../shared/domain/types'
import { submissionApi } from '../features/submission/api'
import type { SubmissionView } from '../features/submission/types'
import { contestApi } from '../features/contest/api'
import type { ContestRules } from '../features/contest/types'

const route = useRoute()
const router = useRouter()
const { t } = useI18n()
const { locale } = useLocale()
const auth = useAuthStore()
const { domainPath, domainId } = useDomain()

/** 从列表进入时走历史返回（保留筛选状态）；直达时回退到列表。 */
function goBackToProblems() {
  if (window.history.state?.back != null) router.back()
  else void router.push(domainPath('/problems'))
}
const slug = computed(() => String(route.params.slug ?? ''))
const problem = ref<ProblemDetail | null>(null)
const selectedLocale = ref('')
const view = ref<'statement' | 'revisions' | 'grants'>('statement')
const isLoading = ref(true)
const hasError = ref(false)
const errorMessage = useNotificationMessage('error')
const actionMessage = useNotificationMessage('success')
const restoringRevisionId = ref('')

const currentRevision = computed(() => problem.value?.currentRevision)
const content = computed(() =>
  selectContent(currentRevision.value?.locales ?? [], selectedLocale.value),
)
const availableLocales = computed(() =>
  availableContents(currentRevision.value?.locales ?? []).map(
    (item) => item.locale,
  ),
)
const isRetracted = computed(
  () =>
    problem.value?.currentRevision.state === 'retracted' ||
    Boolean(problem.value?.deletedAt),
)

/** 域内题目（团队域/个人域，而非根域主题库）。 */
const isDomainOwned = computed(
  () =>
    Boolean(problem.value?.domainId) &&
    problem.value?.domainId !== GLOBAL_DOMAIN_ID,
)

/** 平台管理员（openapi /problems/{slug}/expose：Platform administrators only）。 */
const isPlatformAdmin = computed(() => auth.user?.role === 'admin')
/** 可见性人话标签：团队域/个人域的 private 不再裸展示。 */
const visibilityLabelKey = computed(() =>
  problemVisibilityLabelKey({
    domainId: problem.value?.domainId,
    isGloballyExposed: problem.value?.isGloballyExposed,
  }),
)
const isExposing = ref(false)

async function exposeProblem(reason: string) {
  if (!problem.value) return
  isExposing.value = true
  actionMessage.value = ''
  try {
    problem.value = await problemApi.expose(slug.value, {
      exposed: !problem.value.isGloballyExposed,
      reason: reason.trim(),
    })
    actionMessage.value = problem.value.isGloballyExposed
      ? t('problem.exposeUpdated.exposed')
      : t('problem.exposeUpdated.unexposed')
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    isExposing.value = false
  }
}

function syncSelectedLocale() {
  if (!availableLocales.value.some((item) => item === selectedLocale.value))
    selectedLocale.value =
      selectContent(currentRevision.value?.locales ?? [], locale.value)
        ?.locale ?? ''
}

async function loadProblem() {
  isLoading.value = true
  hasError.value = false
  errorMessage.value = ''
  try {
    problem.value = await problemApi.detail(slug.value)
    syncSelectedLocale()
    void loadSidebarData()
  } catch (error: unknown) {
    hasError.value = true
    errorMessage.value = getApiErrorMessage(
      error,
      t('problem.notFoundOrForbidden'),
    )
  } finally {
    isLoading.value = false
  }
}

/* ------------------------- 侧栏：我的分数与相关比赛 ------------------------- */

const mySubmissions = ref<SubmissionView[]>([])
const relatedContests = ref<ContestRules[]>([])
const translationTasks = ref<TranslationTask[]>([])
/** 支持翻译的两种语言；任意方向（非空源 → 缺失目标）。 */
const TRANSLATABLE_LOCALES = ['zh-CN', 'en-US'] as const
const translateTargets = computed(() => {
  const present = new Set(
    availableContents(problem.value?.currentRevision.locales ?? []).map(
      (item) => item.locale,
    ),
  )
  return TRANSLATABLE_LOCALES.map((locale) => ({
    locale,
    exists: present.has(locale),
  }))
})
/** 至少有一个非空标题的语言可作源，否则无从翻译。 */
const hasTranslatableSource = computed(
  () => availableContents(problem.value?.currentRevision.locales ?? []).length > 0,
)
const isTranslating = ref(false)
const translateError = useNotificationMessage('error')
const translateOk = useNotificationMessage('success')
const overwriteDialog = ref<InstanceType<typeof ConfirmDialog> | null>(null)
let pendingTranslateLocale = ''



/**
 * 发起翻译。overwrite=true 仅用于重译已有语言（需确认）。
 * 任务后台执行：2s 轮询直至 done/failed；done 后刷新详情。
 */
async function startTranslate(targetLocale: string, overwrite: boolean) {
  if (isTranslating.value || !problem.value) return
  isTranslating.value = true
  translateError.value = ''
  try {
    const task = await problemApi.translate(slug.value, {
      targetLocale,
      overwrite,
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
    translationTasks.value.push(task)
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
  }
}

function requestTranslate(targetLocale: string, exists: boolean) {
  if (isTranslating.value) return
  pendingTranslateLocale = targetLocale
  if (exists) overwriteDialog.value?.show()
  else void startTranslate(targetLocale, false)
}

function confirmOverwrite() {
  void startTranslate(pendingTranslateLocale, true)
}

/** 分数展示：去掉多余尾零（点数制可能出现 33.33）。 */
function formatScore(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(2)
}

const myBest = computed(() => {
  let best: { score: number; maxScore?: number } | null = null
  for (const item of mySubmissions.value) {
    const revision = item.currentRevision
    if (!revision || revision.verdictCode === 'compile_error') continue
    if (!best || revision.score > best.score)
      best = { score: revision.score, maxScore: revision.maxScore }
  }
  return best
})
const myLatest = computed(() => {
  const revision = mySubmissions.value[0]?.currentRevision
  return revision
    ? { score: revision.score, maxScore: revision.maxScore }
    : null
})

async function loadSidebarData() {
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
      .list({ domainId: domainId.value, limit: 50 })
      .then((result) => {
        relatedContests.value = result.items.filter((contest) =>
          (contest.problems ?? []).some((p) => p.problemSlug === slug.value),
        )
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

function restoreRevisionReason(revision: ProblemRevision) {
  return t('problemEditor.reasons.restore', {
    revisionNo: revision.revisionNo,
  })
}

async function restoreRevision(revision: ProblemRevision, reason: string) {
  if (!problem.value) return
  restoringRevisionId.value = revision.id
  actionMessage.value = ''
  try {
    problem.value = await problemApi.restoreRevision(slug.value, revision.id, {
      reason: reason.trim() || restoreRevisionReason(revision),
    })
    syncSelectedLocale()
    actionMessage.value = t('problem.revisionRestored')
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    restoringRevisionId.value = ''
  }
}

async function retractProblem(reason: string) {
  actionMessage.value = ''
  try {
    await problemApi.retract(slug.value, {
      reason: reason.trim() || t('problemEditor.reasons.autoRetract'),
    })
    await loadProblem()
    actionMessage.value = t('problem.deleted')
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
  }
}

/* 删除：确认窗 → 进入回收站（retracted 修订保留完整历史，可随时恢复）。 */
const deleteDialog = ref<InstanceType<typeof ConfirmDialog> | null>(null)
const deleteConfirmMessage = computed(() =>
  t('problem.deleteConfirmMessage', {
    title: content.value?.title ?? problem.value?.slug ?? '',
  }),
)

function askDelete() {
  deleteDialog.value?.show()
}

async function restoreProblem(reason: string) {
  actionMessage.value = ''
  try {
    problem.value = await problemApi.restore(slug.value, {
      reason: reason.trim() || t('problemEditor.reasons.autoRestoreProblem'),
    })
    syncSelectedLocale()
    actionMessage.value = t('problem.restored')
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
  }
}

/** 操作主体：解析为显示名（缓存），自己显示"我"，未解析显示截断 id。 */
const { names: userNames, resolve: resolveUserName } = useUserNames()
function actorLabel(actorId: string | undefined): string {
  if (!actorId) return '—'
  if (actorId === auth.user?.id) return t('common.currentUser')
  return userNames.value.get(actorId) ?? `${actorId.slice(0, 8)}…`
}
function actorLink(actorId: string | undefined) {
  return actorId ? `/users/${actorId}/profile` : ''
}
watch(
  () =>
    `${problem.value?.revisions?.map((r) => r.createdBy).join(',') ?? ''}|${problem.value?.metaUpdatedBy ?? ''}|${translationTasks.value.length}`,
  () => {
    for (const revision of problem.value?.revisions ?? [])
      resolveUserName(revision.createdBy)
    resolveUserName(problem.value?.metaUpdatedBy)
    for (const task of translationTasks.value) resolveUserName(task.actor)
  },
)

function formatDateTime(value: string | null) {
  return value
    ? new Intl.DateTimeFormat(locale.value, {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(new Date(value))
    : '—'
}

watch(locale, () => {
  selectedLocale.value = locale.value
  syncSelectedLocale()
})
watch(availableLocales, syncSelectedLocale, { flush: 'sync' })
watch(slug, loadProblem)
onMounted(loadProblem)
</script>

<template>
  <section class="page">
    <a
      class="back-link"
      href="javascript:void(0)"
      @click.prevent="goBackToProblems"
    >
      ← {{ $t('problem.list') }}
    </a>
    <div
      v-if="isLoading"
      class="card status-card"
    >
      {{ $t('common.loading') }}
    </div>
    <div
      v-else-if="hasError"
      class="card status-card"
    >
      <button
        class="primary"
        type="button"
        @click="loadProblem"
      >
        {{ $t('common.retry') }}
      </button>
    </div>

    <template v-else-if="problem">
      <div class="page-heading">
        <div>
          <p class="eyebrow">
            {{ problem.bank.displayName }} /
            {{ problem.currentRevision.typeCode }}
          </p>
          <h1>
            {{ content?.title ?? problem.slug }}
            <span
              v-if="problem.isGloballyExposed"
              class="problem-domain-badge"
              :title="$t('problem.isGloballyExposed')"
            >🌐</span>
          </h1>
          <p class="mono muted">
            {{ problem.slug }}
          </p>
        </div>
      </div>

      <!-- 左主列（题面/历史/权限） + 右侧栏（上按钮、下信息），LOJ 风格 -->
      <div class="problem-detail-layout">
        <div class="problem-detail-main">
          <JudgeConfigNotice
            :type="problem.currentRevision.typeCode"
            :config="problem.currentRevision.typeConfig ?? {}"
          />
          <div class="tabs">
            <button
              :class="{ active: view === 'statement' }"
              type="button"
              @click="view = 'statement'"
            >
              {{ $t('problem.statement') }}
            </button>
            <button
              :class="{ active: view === 'revisions' }"
              type="button"
              @click="view = 'revisions'"
            >
              {{ $t('problem.revisionHistory') }}
            </button>
            <button
              :class="{ active: view === 'grants' }"
              type="button"
              @click="view = 'grants'"
            >
              {{ $t('problem.grants') }}
            </button>
          </div>

          <article
            v-if="view === 'statement'"
            class="card problem-detail"
          >
            <div class="inline-toolbar">
              <label class="compact-label">
                {{ $t('common.language') }}
                <select v-model="selectedLocale">
                  <option
                    v-for="item in availableLocales"
                    :key="item"
                    :value="item"
                  >
                    {{ item }}
                  </option>
                </select>
              </label>
            </div>
            <StatementRenderer
              v-if="content"
              :key="content.locale"
              :content="content"
            />
          </article>

          <section
            v-else-if="view === 'revisions'"
            class="card data-table revision-history"
          >
            <div class="data-row data-head revision-grid">
              <span>{{ $t('problem.revision') }}</span>
              <span>{{ $t('problem.state') }}</span>
              <span>{{ $t('problem.visibility') }}</span>
              <span>{{ $t('problemEditor.changedBy') }}</span>
              <span>{{ $t('problemEditor.reason') }}</span>
              <span>{{ $t('problem.createdAt') }}</span>
              <span>{{ $t('problem.publishedAt') }}</span>
              <span>{{ $t('common.actions') }}</span>
            </div>
            <div
              v-for="revision in problem.revisions"
              :key="revision.id"
              class="data-row revision-grid"
            >
              <span>#{{ revision.revisionNo }}</span>
              <span>{{ revision.state }}</span>
              <span>{{ revision.visibility }}</span>
              <RouterLink
                class="meta-actor"
                :to="actorLink(revision.createdBy)"
                :title="revision.createdBy"
              >
                {{ actorLabel(revision.createdBy) }}
              </RouterLink>
              <span class="table-note">
                {{ revision.reason || '—' }}
              </span>
              <span>{{ formatDateTime(revision.createdAt) }}</span>
              <span>{{ formatDateTime(revision.publishedAt) }}</span>
              <span class="table-actions">
                <ReasonAction
                  :action-label="$t('common.restore')"
                  :auto-reason="restoreRevisionReason(revision)"
                  button-class="small-button"
                  :disabled="
                    restoringRevisionId === revision.id ||
                      revision.id === problem.currentRevisionId
                  "
                  @run="(reason: string) => restoreRevision(revision, reason)"
                />
              </span>
            </div>
          </section>

          <div
            v-else
            class="card data-table"
          >
            <p
              v-if="problem.grants.length === 0"
              class="muted"
            >
              {{ $t('common.empty') }}
            </p>
            <template v-else>
              <div class="data-row data-head grant-grid">
                <span>{{ $t('problem.grantFields.subject') }}</span>
                <span>{{ $t('problem.grantFields.permission') }}</span>
                <span>{{ $t('problem.grantFields.effect') }}</span>
                <span>{{ $t('problem.grantFields.expiresAt') }}</span>
                <span>{{ $t('problem.grantFields.createdAt') }}</span>
              </div>
              <div
                v-for="grant in problem.grants"
                :key="grant.id"
                class="data-row grant-grid"
              >
                <span>
                  {{ grant.subjectKind }}
                  <br>
                  <span class="mono table-note">{{ grant.subjectId }}</span>
                </span>
                <span>{{ grant.permission }}</span>
                <span>{{ grant.effect }}</span>
                <span>{{ formatDateTime(grant.expiresAt) }}</span>
                <span>{{ formatDateTime(grant.createdAt) }}</span>
              </div>
            </template>
          </div>
        </div>

        <aside class="problem-sidebar">
          <!-- 上：操作按钮（LOJ 风格：整块连续、行间细分隔线、图标+文字左对齐） -->
          <nav
            class="card side-actions"
            :aria-label="$t('common.actions')"
          >
            <RouterLink
              class="side-action side-action--primary side-action--submit"
              :to="domainPath(`/problems/${problem.slug}/submit`)"
            >
              {{ $t('problem.solve') }}
            </RouterLink>
            <RouterLink
              class="side-action side-action--submissions"
              :to="domainPath(`/problems/${problem.slug}/submissions`)"
            >
              {{ $t('problem.submissions') }}
            </RouterLink>
            <RouterLink
              class="side-action side-action--ide"
              :to="domainPath(`/problems/${problem.slug}/ide`)"
            >
              {{ $t('ide.title') }}
            </RouterLink>
            <RouterLink
              class="side-action side-action--edit"
              :to="domainPath(`/problems/${problem.slug}/edit`)"
            >
              {{ $t('common.edit') }}
            </RouterLink>
            <RouterLink
              class="side-action side-action--testdata"
              :to="domainPath(`/problems/${problem.slug}/edit?tab=testdata`)"
            >
              {{ $t('problem.testdata') }}
            </RouterLink>
            <RouterLink
              class="side-action side-action--grants"
              :to="domainPath(`/problems/${problem.slug}/grants`)"
            >
              {{ $t('problem.grants') }}
            </RouterLink>
            <button
              v-if="!isRetracted"
              type="button"
              class="side-action side-action--retract side-action--danger"
              @click="askDelete"
            >
              {{ $t('problem.delete') }}
            </button>
            <button
              v-else
              type="button"
              class="side-action side-action--restore"
              @click="restoreProblem(t('problemEditor.reasons.autoRestoreProblem'))"
            >
              {{ $t('problem.restoreProblem') }}
            </button>
            <ReasonAction
              v-if="isPlatformAdmin && isDomainOwned"
              :action-label="
                problem.isGloballyExposed
                  ? $t('problem.revokeExpose')
                  : $t('problem.expose')
              "
              :auto-reason="
                problem.isGloballyExposed
                  ? $t('problem.reasons.revokeExpose')
                  : $t('problem.reasons.expose')
              "
              button-class="side-action side-action--expose"
              :disabled="isExposing"
              @run="exposeProblem"
            />
          </nav>

          <!-- 翻译：任意方向（非空源 → 缺失目标）；已有语言走重译（overwrite） -->
          <section
            v-if="auth.user"
            class="card side-info"
          >
            <h2>{{ $t('translation.title') }}</h2>
            <div
              v-for="target in translateTargets"
              :key="target.locale"
              class="translate-row"
            >
              <button
                type="button"
                class="secondary small-button"
                :disabled="isTranslating || (target.exists && !hasTranslatableSource) || (!target.exists && !hasTranslatableSource)"
                @click="requestTranslate(target.locale, target.exists)"
              >
                {{
                  target.exists
                    ? $t('translation.retranslate', { locale: target.locale })
                    : $t('translation.translate', { locale: target.locale })
                }}
              </button>
            </div>
            <span
              v-if="isTranslating"
              class="muted translation-status"
            >{{ $t('translation.running') }}</span>
          </section>

          <!-- 下：题目信息 -->
          <section class="card side-info">
            <h2>{{ $t('problem.info.title') }}</h2>
            <dl class="side-info-list">
              <div>
                <dt>{{ $t('problem.state') }}</dt>
                <dd>
                  <span
                    v-if="problem.myStatus"
                    class="side-status"
                    :class="`side-status--${problem.myStatus}`"
                  >{{ $t(`problem.myStatus.${problem.myStatus}`) }}</span>
                  <span
                    v-else
                    class="muted"
                  >{{ $t('problem.info.notSubmitted') }}</span>
                </dd>
              </div>
              <div>
                <dt>{{ $t('problem.difficulty') }}</dt>
                <dd>
                  <span
                    v-if="!isUnratedDifficulty(problem.difficulty)"
                    class="difficulty-badge"
                  >{{ difficultyBadge(problem.difficulty) }}</span>
                  <span
                    v-else
                    class="muted"
                  >{{ $t('problem.difficultyUnrated') }}</span>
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
                  <span
                    v-if="problem.stats"
                    class="muted side-info-note"
                  >
                    {{ problem.stats.acceptedCount }}/{{ problem.stats.submissionCount }}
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
                    >/ {{ formatScore(myBest.maxScore) }}</span>
                  </template>
                  <span
                    v-else
                    class="muted"
                  >—</span>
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
                    >/ {{ formatScore(myLatest.maxScore) }}</span>
                  </template>
                  <span
                    v-else
                    class="muted"
                  >—</span>
                </dd>
              </div>
              <div>
                <dt>{{ $t('problem.visibility') }}</dt>
                <dd>{{ $t(visibilityLabelKey) }}</dd>
              </div>
              <div>
                <dt>{{ $t('problem.currentRevision') }}</dt>
                <dd>#{{ problem.currentRevision.revisionNo }}</dd>
              </div>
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
          <section class="card side-info">
            <h2>{{ $t('problem.info.contests') }}</h2>
            <p
              v-if="relatedContests.length === 0"
              class="muted"
            >
              {{ $t('problem.info.noContests') }}
            </p>
            <ul
              v-else
              class="side-contest-list"
            >
              <li
                v-for="contest in relatedContests"
                :key="contest.id"
              >
                <RouterLink :to="domainPath(`/contests/${contest.id}`)">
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

      <!-- 删除确认：进入回收站，管理员可随时恢复 -->
      <ConfirmDialog
        ref="deleteDialog"
        :title="$t('problem.deleteConfirmTitle')"
        :message="deleteConfirmMessage"
        :confirm-label="$t('problem.delete')"
        danger
        @confirm="retractProblem('')"
      />

      <!-- 重译确认：覆盖已有语言内容（产生新修订，旧版本保留在历史） -->
      <ConfirmDialog
        ref="overwriteDialog"
        :title="$t('translation.overwriteTitle')"
        :message="$t('translation.overwriteMessage', { locale: pendingTranslateLocale })"
        :confirm-label="$t('translation.retranslateConfirm')"
        danger
        @confirm="confirmOverwrite"
      />
    </template>
  </section>
</template>

<style scoped>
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

/* 行基础样式：RouterLink 行与 ReasonAction 内部按钮共用同一套声明 */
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
  transition: background 0.15s, color 0.15s;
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
  content: "";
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
