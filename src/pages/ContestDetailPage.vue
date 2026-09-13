<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { contestApi } from '../features/contest/api'
import type { ContestRules } from '../features/contest/types'
import ContestScoreboard from '../features/contest/components/ContestScoreboard.vue'
import CodeEditor from '../shared/components/CodeEditor.vue'
import ReasonAction from '../shared/components/ReasonAction.vue'
import { useDomain } from '../shared/domain/useDomain'
import { useAuthStore } from '../features/auth/stores/auth'
import { getApiErrorMessage } from '../shared/api/http'
import { ensureRecaptchaV3Token } from '../shared/domain/useRecaptcha'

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
const isLoading = ref(true)
const errorMessage = ref('')
const actionMessage = ref('')

const isRegistering = ref(false)

const submitLabel = ref('')
const submitLanguage = ref<'python3' | 'go' | 'cpp17'>('python3')
const submitSource = ref('')
const isSubmitting = ref(false)
const submitError = ref('')

const monacoLanguage = computed(() =>
  submitLanguage.value === 'python3'
    ? 'python'
    : submitLanguage.value === 'cpp17'
      ? 'cpp'
      : 'go',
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
  if (!submitSource.value.trim() || !submitLabel.value) {
    submitError.value = t('problemSubmit.codeRequired')
    return
  }
  isSubmitting.value = true
  submitError.value = ''
  try {
    await ensureRecaptchaV3Token('contest_submission')
    const result = await contestApi.submit(contestId.value, {
      problemLabel: submitLabel.value,
      language: submitLanguage.value,
      source: submitSource.value,
    })
    submitSource.value = ''
    actionMessage.value = t('contest.submitted')
    await router.push(`/submissions/${result.id}`)
  } catch (error: unknown) {
    submitError.value = getApiErrorMessage(error)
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
    <RouterLink
      class="back-link"
      :to="domainPath('/contests')"
    >
      ← {{ $t('contest.list') }}
    </RouterLink>

    <p
      v-if="errorMessage"
      class="error-message card"
    >
      {{ errorMessage }}
    </p>
    <p
      v-if="actionMessage"
      class="success-message card"
    >
      {{ actionMessage }}
    </p>

    <div
      v-if="isLoading"
      class="card status-card"
    >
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
            >🌐</span>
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
          <strong>{{ contest.format }} · {{ $t(`contest.format.${contest.format}`) }}</strong>
          <span class="muted">{{ $t('contest.startsAt') }}</span>
          <strong>{{ formatTime(contest.startsAt) }}</strong>
          <span class="muted">{{ $t('contest.endsAt') }}</span>
          <strong>{{ formatTime(contest.endsAt) }}</strong>
          <span class="muted">{{ $t('contest.participationLabel') }}</span>
          <strong>{{ $t(`contest.participation.${contest.participation}`) }}</strong>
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
            <template v-if="problem.maxSubmissions ?? contest.maxSubmissionsPerProblem">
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
          <label>
            {{ $t('problemSubmit.language') }}
            <select v-model="submitLanguage">
              <option value="python3">python3</option>
              <option value="go">go</option>
              <option value="cpp17">cpp17</option>
            </select>
          </label>
        </div>
        <div class="contest-editor">
          <CodeEditor
            v-model="submitSource"
            :language="monacoLanguage"
          />
        </div>
        <p
          v-if="submitError"
          class="error-message"
        >
          {{ submitError }}
        </p>
        <button
          class="primary"
          type="button"
          :disabled="isSubmitting || contestState !== 'running'"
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
    </template>
  </section>
</template>

<style scoped>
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
