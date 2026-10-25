<script setup lang="ts">
import OutputAnswerEditor from '../features/submission/components/OutputAnswerEditor.vue'
import {
  answerFiles,
  answersReady,
  type AnswerDraft,
} from '../features/submission/answer-files'

import { problemApi } from '../features/problem/api'
import type { ProblemDetail } from '../features/problem/types'
import {
  isDualSource,
  submissionSources,
} from '../features/problem/judge-config'
import { submissionSourceError } from '../features/submission/source-errors'
import {
  firstLanguageRef,
  isRefAllowed,
  templateFor,
} from '../features/problem/problem-languages'
import { useLanguageTemplate } from '../features/problem/use-language-template'
import LanguagePicker from '../features/problem/components/LanguagePicker.vue'
import ConfirmDialog from '../shared/components/ConfirmDialog.vue'
import JudgeConfigNotice from '../features/problem/components/JudgeConfigNotice.vue'

import { useNotificationMessage } from '../shared/notifications/notifications'
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { contestApi } from '../features/contest/api'
import type { ContestRules } from '../features/contest/types'
import ContestScoreboard from '../features/contest/components/ContestScoreboard.vue'
import CodeEditor from '../shared/components/CodeEditor.vue'
import ReasonAction from '../shared/components/ReasonAction.vue'
import { useDomain } from '../shared/domain/useDomain'
import { usePageTitle } from '../shared/navigation/usePageTitle'
import { useAuthStore } from '../features/auth/stores/auth'
import { getApiErrorMessage } from '../shared/api/http'

/**
 * 比赛详情：规则概览 + 题目列表 + 报名 + 赛内提交 + 赛制感知榜单。
 * - 榜单复用 ContestScoreboard（fully_open/csp/noi/acm + ACM 封榜）；
 * - 提交走 /contests/{id}/submit（problemLabel 寻址，已报名者对私有题
 *   获得比赛内临时权限）；
 * - 管理者（创建者/域管理员）可撤回；平台管理员可公开化（expose）。
 */
const route = useRoute()
const router = useRouter()
const { t } = useI18n()
const auth = useAuthStore()
const { domainId, domainPath, role } = useDomain()

const contestId = computed(() => String(route.params.contestId ?? ''))

const contest = ref<ContestRules | null>(null)
usePageTitle(() => contest.value?.name)
const isLoading = ref(true)
const errorMessage = useNotificationMessage('error')
const actionMessage = useNotificationMessage('success')

const isRegistering = ref(false)

const submitLabel = ref('')
const submitLanguage = ref('')
const submitSource = ref('')
const partnerSource = ref('')
const selectedProblem = ref<ProblemDetail | null>(null)
const outputOnly = computed(
  () => selectedProblem.value?.currentRevision.typeCode === 'output_only',
)
const answers = ref<AnswerDraft[]>([])
const answersBusy = ref(false)
const { confirmVisible, lastTemplate, switchTo, confirm, cancel } =
  useLanguageTemplate(
    () => selectedProblem.value,
    submitSource,
    submitLanguage,
    partnerSource,
  )
const pickerRef = ref<InstanceType<typeof LanguagePicker> | null>(null)
const confirmDialog = ref<InstanceType<typeof ConfirmDialog> | null>(null)
watch(confirmVisible, (visible) => {
  if (visible) confirmDialog.value?.show()
})
function onSwitchCancel() {
  cancel()
  pickerRef.value?.reset()
}
const configLoading = ref(false)
const configError = ref('')
const plainEditor = ref(
  localStorage.getItem('oj.submission.disableAdvancedEditor') === 'true',
)
const selectedProblemSlug = computed(
  () =>
    contest.value?.problems.find((item) => item.label === submitLabel.value)
      ?.problemSlug ?? '',
)
const dualSource = computed(() =>
  isDualSource(
    selectedProblem.value?.currentRevision.typeCode ?? '',
    selectedProblem.value?.currentRevision.typeConfig,
  ),
)
let configRequest = 0
async function loadProblemConfig() {
  const run = ++configRequest
  selectedProblem.value = null
  submitLanguage.value = ''
  configError.value = ''
  if (!selectedProblemSlug.value) {
    configLoading.value = false
    return
  }
  configLoading.value = true
  try {
    const detail = await contestApi
      .problem(contestId.value, submitLabel.value)
      .then((result) => {
        if (!result.problem) throw new Error('Missing contest problem')
        return result.problem
      })
      .catch(() => problemApi.detail(selectedProblemSlug.value))
    if (run !== configRequest) return
    selectedProblem.value = detail
    submitLanguage.value = firstLanguageRef(detail) ?? ''
    const template = templateFor(detail, submitLanguage.value) ?? ''
    if (!submitSource.value.trim() || submitSource.value === lastTemplate.value)
      submitSource.value = template
    if (
      !partnerSource.value.trim() ||
      partnerSource.value === lastTemplate.value
    )
      partnerSource.value = template
    lastTemplate.value = template
  } catch (error) {
    if (run === configRequest) configError.value = getApiErrorMessage(error)
  } finally {
    if (run === configRequest) configLoading.value = false
  }
}
watch(selectedProblemSlug, loadProblemConfig)
const isSubmitting = ref(false)
const submitError = useNotificationMessage('error')

const monacoLanguage = computed(
  () => submitLanguage.value.split('/')[0] || 'plaintext',
)

const isManager = computed(
  () =>
    contest.value?.createdBy === auth.user?.id ||
    ['owner', 'super_admin', 'admin'].includes(role.value),
)
const isPlatformAdmin = computed(() => auth.user?.role === 'admin')

const contestState = computed<'upcoming' | 'running' | 'ended'>(() => {
  if (!contest.value) return 'upcoming'
  const now = Date.now()
  if (now < new Date(contest.value.startsAt).getTime()) return 'upcoming'
  if (now > new Date(contest.value.endsAt).getTime()) return 'ended'
  return 'running'
})

async function load() {
  isLoading.value = true
  errorMessage.value = ''
  try {
    contest.value = await contestApi.detail(contestId.value)
    submitLabel.value = contest.value.problems[0]?.label ?? ''
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    isLoading.value = false
  }
}

async function register(withdrawn: boolean) {
  isRegistering.value = true
  actionMessage.value = ''
  errorMessage.value = ''
  try {
    const result = await contestApi.register(contestId.value, {
      withdrawn,
      reason: withdrawn
        ? t('contest.reasons.withdraw')
        : t('contest.reasons.register'),
    })
    actionMessage.value = result.registered
      ? t('contest.registered')
      : t('contest.withdrawn')
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    isRegistering.value = false
  }
}

async function submitCode() {
  if (
    isSubmitting.value ||
    (!outputOnly.value &&
      !isRefAllowed(selectedProblem.value, submitLanguage.value))
  )
    return
  if (outputOnly.value) {
    if (
      !answersReady(answers.value) ||
      answersBusy.value ||
      !submitLabel.value ||
      configLoading.value
    )
      return
    isSubmitting.value = true
    try {
      const result = await contestApi.submitAnswers(
        contestId.value,
        { problemLabel: submitLabel.value },
        answerFiles(answers.value),
      )
      await router.push(`/submissions/${result.id}`)
    } catch (error) {
      submitError.value =
        error instanceof Error && error.message.startsWith('outputAnswers.')
          ? t(error.message)
          : getApiErrorMessage(error)
    } finally {
      isSubmitting.value = false
    }
    return
  }
  if (!submitSource.value.trim() || !submitLabel.value) {
    submitError.value = t('problemSubmit.codeRequired')
    return
  }
  if (!selectedProblem.value || configLoading.value) return
  let sources: { source: string; partnerSource?: string }
  try {
    sources = submissionSources(
      selectedProblem.value.currentRevision.typeCode,
      selectedProblem.value.currentRevision.typeConfig ?? {},
      submitSource.value,
      partnerSource.value,
    )
  } catch (error) {
    submitError.value = t(
      error instanceof Error ? error.message : 'judgeConfig.sourceSize',
    )
    return
  }
  isSubmitting.value = true
  submitError.value = ''
  try {
    const result = await contestApi.submit(contestId.value, {
      problemLabel: submitLabel.value,
      language: submitLanguage.value,
      ...sources,
    })
    submitSource.value = ''
    actionMessage.value = t('contest.submitted')
    await router.push(`/submissions/${result.id}`)
  } catch (error: unknown) {
    submitError.value = submissionSourceError(
      error,
      sources.partnerSource !== undefined,
      t,
    )
  } finally {
    isSubmitting.value = false
  }
}

function retractContest(reason: string) {
  void run(async () => {
    await contestApi.retract(contestId.value, reason)
    actionMessage.value = t('contest.retracted')
  })
}

function exposeContest(reason: string) {
  void run(async () => {
    const updated = await contestApi.expose(contestId.value, {
      exposed: contest.value?.visibility !== 'global',
      reason,
    })
    contest.value = updated
    actionMessage.value = t('contest.exposeUpdated')
  })
}

async function run(action: () => Promise<void>) {
  actionMessage.value = ''
  errorMessage.value = ''
  try {
    await action()
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
  }
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleString()
}

onMounted(load)
</script>

<template>
  <section class="page contest-detail">
    <RouterLink class="back-link" :to="domainPath('/contests')">
      ← {{ $t('contest.list') }}
    </RouterLink>

    <div v-if="isLoading" class="card status-card">
      {{ $t('common.loading') }}
    </div>

    <template v-else-if="contest">
      <!-- 概览 -->
      <div class="card contest-overview">
        <div class="contest-overview-head">
          <h1>
            {{ contest.name }}
            <span
              v-if="contest.visibility === 'global'"
              :title="$t('contest.globalVisibility')"
              >🌐</span
            >
          </h1>
          <div class="contest-overview-actions">
            <span :class="`contest-state contest-state--${contestState}`">
              {{ $t(`contest.state.${contestState}`) }}
            </span>
            <button
              v-if="contestState === 'upcoming' || contestState === 'running'"
              class="primary"
              type="button"
              :disabled="isRegistering"
              @click="register(false)"
            >
              {{ $t('contest.register') }}
            </button>
            <ReasonAction
              v-if="isManager && !contest.deletedAt"
              :action-label="$t('contest.retract')"
              :auto-reason="$t('contest.reasons.retract')"
              button-class="secondary"
              @run="retractContest"
            />
            <ReasonAction
              v-if="isPlatformAdmin && contest.visibility !== 'global'"
              :action-label="$t('contest.expose')"
              :auto-reason="$t('contest.reasons.expose')"
              button-class="secondary"
              @run="exposeContest"
            />
          </div>
        </div>

        <div class="contest-overview-grid">
          <span class="muted">{{ $t('contest.formatLabel') }}</span>
          <strong
            >{{ contest.format }} ·
            {{ $t(`contest.format.${contest.format}`) }}</strong
          >
          <span class="muted">{{ $t('contest.startsAt') }}</span>
          <strong>{{ formatTime(contest.startsAt) }}</strong>
          <span class="muted">{{ $t('contest.endsAt') }}</span>
          <strong>{{ formatTime(contest.endsAt) }}</strong>
          <span class="muted">{{ $t('contest.participationLabel') }}</span>
          <strong>{{
            $t(`contest.participation.${contest.participation}`)
          }}</strong>
          <span class="muted">{{ $t('contest.scoreBasisLabel') }}</span>
          <strong>{{ $t(`contest.scoreBasis.${contest.scoreBasis}`) }}</strong>
          <span class="muted">{{ $t('contest.freezeMinutes') }}</span>
          <strong>{{ contest.freezeMinutes ?? 0 }} min</strong>
          <span class="muted">{{ $t('contest.penaltyMinutes') }}</span>
          <strong>{{ contest.penaltyMinutes ?? 0 }} min</strong>
        </div>
      </div>

      <!-- 题目列表 -->
      <div class="card contest-problems">
        <h2>{{ $t('contest.problems') }}</h2>
        <div
          v-for="problem in contest.problems"
          :key="problem.label"
          class="contest-problem-row"
        >
          <span class="contest-problem-label mono">{{ problem.label }}</span>
          <span class="contest-problem-slug">{{ problem.problemSlug }}</span>
          <span class="muted">
            {{ problem.points !== undefined ? `${problem.points} pts` : '' }}
            <template
              v-if="problem.maxSubmissions ?? contest.maxSubmissionsPerProblem"
            >
              · {{ $t('contest.maxSubmissions') }}:
              {{ problem.maxSubmissions ?? contest.maxSubmissionsPerProblem }}
            </template>
          </span>
        </div>
      </div>

      <!-- 赛内提交 -->
      <div class="card contest-submit">
        <h2>{{ $t('contest.inContestSubmit') }}</h2>
        <p class="muted">
          {{ $t('contest.submitHint') }}
        </p>
        <div class="contest-form-grid">
          <label>
            {{ $t('contest.problemLabel') }}
            <select v-model="submitLabel">
              <option
                v-for="problem in contest.problems"
                :key="problem.label"
                :value="problem.label"
              >
                {{ problem.label }} · {{ problem.problemSlug }}
              </option>
            </select>
          </label>
          <LanguagePicker
            v-if="!outputOnly"
            ref="pickerRef"
            v-model="submitLanguage"
            :problem="selectedProblem"
            :disabled="configLoading || isSubmitting"
            @change="switchTo"
          />
        </div>
        <p v-if="configLoading">
          {{ $t('common.loading') }}
        </p>
        <p v-else-if="configError" role="alert">
          {{ configError }}
          <button type="button" @click="loadProblemConfig">
            {{ $t('common.retry') }}
          </button>
        </p>
        <JudgeConfigNotice
          v-if="selectedProblem"
          :type="selectedProblem.currentRevision.typeCode"
          :config="selectedProblem.currentRevision.typeConfig ?? {}"
        />
        <label v-if="!outputOnly" class="checkbox-label"
          ><input v-model="plainEditor" type="checkbox" />{{
            $t('problemSubmit.disableAdvancedEditor')
          }}</label
        >
        <OutputAnswerEditor
          v-if="outputOnly"
          :key="selectedProblemSlug"
          v-model="answers"
          :names="selectedProblem?.submissionFiles ?? []"
          :disabled="isSubmitting"
          @busy="answersBusy = $event"
        />
        <div v-else class="contest-editors" :class="{ dual: dualSource }">
          <section class="contest-editor">
            <h3 v-if="dualSource">
              {{ $t('judgeConfig.mainProgram') }}
            </h3>
            <CodeEditor
              v-if="!plainEditor"
              v-model="submitSource"
              :language="monacoLanguage"
            /><textarea
              v-else
              v-model="submitSource"
              class="plain-code-editor"
              :aria-label="$t('judgeConfig.mainProgram')"
              spellcheck="false"
            />
          </section>
          <section v-if="dualSource" class="contest-editor">
            <h3>{{ $t('judgeConfig.partnerProgram') }}</h3>
            <CodeEditor
              v-if="!plainEditor"
              v-model="partnerSource"
              :language="monacoLanguage"
            /><textarea
              v-else
              v-model="partnerSource"
              class="plain-code-editor"
              :aria-label="$t('judgeConfig.partnerProgram')"
              spellcheck="false"
            />
          </section>
        </div>

        <button
          class="primary"
          type="button"
          :disabled="
            isSubmitting ||
            configLoading ||
            !selectedProblem ||
            (outputOnly
              ? !answersReady(answers) || answersBusy
              : !isRefAllowed(selectedProblem, submitLanguage)) ||
            contestState !== 'running'
          "
          @click="submitCode"
        >
          {{ $t('common.submit') }}
        </button>
      </div>

      <!-- 榜单 -->
      <ContestScoreboard
        :domain-id="domainId"
        :contest-id="contestId"
        :format="contest.format"
        :timing="{
          startsAt: contest.startsAt,
          endsAt: contest.endsAt,
          freezeMinutes: contest.freezeMinutes,
          unfrozenAt: contest.scoreboardUnfrozenAt ?? null,
        }"
        :is-manager="isManager"
      />
      <ConfirmDialog
        ref="confirmDialog"
        :title="$t('problemSubmit.switchTitle')"
        :message="$t('problemSubmit.switchReplace')"
        :confirm-label="$t('common.confirm')"
        danger
        @confirm="confirm"
        @cancel="onSwitchCancel"
      />
    </template>
  </section>
</template>

<style scoped>
.contest-editors {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 16px;
}
.contest-editors.dual {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.contest-editor {
  min-width: 0;
}
@media (max-width: 800px) {
  .contest-editors.dual {
    grid-template-columns: minmax(0, 1fr);
  }
}
.contest-detail {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.contest-overview-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.contest-overview-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.contest-overview-grid {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 6px 16px;
  font-size: 14px;
  margin-top: 10px;
}

.contest-state {
  font-size: 12px;
  padding: 2px 10px;
  border-radius: 999px;
  border: 1px solid currentColor;
}

.contest-state--running {
  color: #2f9e6e;
}

.contest-state--upcoming {
  color: #4c6ef5;
}

.contest-state--ended {
  color: #9aa4b2;
}

.contest-problem-row {
  display: grid;
  grid-template-columns: 48px 1fr auto;
  gap: 12px;
  padding: 8px 0;
  border-bottom: 1px solid color-mix(in srgb, currentColor 8%, transparent);
  font-size: 14px;
}

.contest-problem-row:last-child {
  border-bottom: none;
}

.contest-problem-label {
  font-weight: 700;
}

.contest-form-grid {
  display: grid;
  grid-template-columns: 2fr 1fr;
  gap: 12px;
  margin: 10px 0;
}

.contest-form-grid label {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 13px;
}

.contest-editor {
  border: 1px solid color-mix(in srgb, currentColor 12%, transparent);
  border-radius: 8px;
  overflow: hidden;
  min-height: 220px;
  margin-bottom: 10px;
}
</style>
