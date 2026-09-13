<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { problemApi } from '../features/problem/api'
import type { ProblemDetail, ProblemRevision } from '../features/problem/types'
import { useAuthStore } from '../features/auth/stores/auth'
import MarkdownRenderer from '../shared/components/MarkdownRenderer.vue'
import ReasonAction from '../shared/components/ReasonAction.vue'
import { getApiErrorMessage } from '../shared/api/http'
import { useLocale } from '../shared/i18n/useLocale'
import { useDomain } from '../shared/domain/useDomain'
import { problemVisibilityLabelKey } from '../shared/domain/object-visibility'
import { GLOBAL_DOMAIN_ID } from '../shared/domain/types'

const route = useRoute()
const { t } = useI18n()
const { locale } = useLocale()
const auth = useAuthStore()
const { domainPath } = useDomain()
const slug = computed(() => String(route.params.slug ?? ''))
const problem = ref<ProblemDetail | null>(null)
const selectedLocale = ref('')
const view = ref<'statement' | 'revisions' | 'grants'>('statement')
const isLoading = ref(true)
const hasError = ref(false)
const errorMessage = ref('')
const actionMessage = ref('')
const restoringRevisionId = ref('')

const currentRevision = computed(() => problem.value?.currentRevision)
const content = computed(() => {
  const locales = currentRevision.value?.locales ?? []
  return (
    locales.find((item) => item.locale === selectedLocale.value) ?? locales[0]
  )
})
const availableLocales = computed(
  () => currentRevision.value?.locales.map((item) => item.locale) ?? [],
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
    actionMessage.value = getApiErrorMessage(error)
  } finally {
    isExposing.value = false
  }
}

function syncSelectedLocale() {
  if (!availableLocales.value.some((item) => item === selectedLocale.value))
    selectedLocale.value =
      currentRevision.value?.locales[0]?.locale ?? locale.value
}

async function loadProblem() {
  isLoading.value = true
  hasError.value = false
  errorMessage.value = ''
  try {
    problem.value = await problemApi.detail(slug.value)
    syncSelectedLocale()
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
    actionMessage.value = getApiErrorMessage(error)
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
    actionMessage.value = t('problem.retracted')
  } catch (error: unknown) {
    actionMessage.value = getApiErrorMessage(error)
  }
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
    actionMessage.value = getApiErrorMessage(error)
  }
}

function actorLabel(actorId: string | undefined) {
  if (!actorId) return '—'
  if (actorId === auth.user?.id) return t('common.currentUser')
  return `${actorId.slice(0, 8)}…`
}

function formatDateTime(value: string | null) {
  return value
    ? new Intl.DateTimeFormat(locale.value, {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(new Date(value))
    : '—'
}

watch(locale, syncSelectedLocale)
watch(slug, loadProblem)
onMounted(loadProblem)
</script>

<template>
  <section class="page">
    <RouterLink
      class="back-link"
      :to="domainPath('/problems')"
    >
      ← {{ $t('problem.list') }}
    </RouterLink>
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
      <p class="error-message">
        {{ errorMessage }}
      </p>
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
        <div class="action-column">
          <RouterLink
            class="primary"
            :to="domainPath(`/problems/${problem.slug}/submit`)"
          >
            {{ $t('problem.solve') }}
          </RouterLink>
          <RouterLink
            class="secondary"
            :to="domainPath(`/problems/${problem.slug}/submissions`)"
          >
            {{ $t('problem.submissions') }}
          </RouterLink>
          <RouterLink
            class="secondary"
            :to="domainPath(`/problems/${problem.slug}/edit`)"
          >
            {{ $t('common.edit') }}
          </RouterLink>
          <RouterLink
            class="secondary"
            :to="domainPath(`/problems/${problem.slug}/testdata`)"
          >
            {{ $t('problem.testdata') }}
          </RouterLink>
          <RouterLink
            class="secondary"
            :to="domainPath(`/problems/${problem.slug}/grants`)"
          >
            {{ $t('problem.grants') }}
          </RouterLink>
          <ReasonAction
            v-if="!isRetracted"
            :action-label="$t('problem.retract')"
            :auto-reason="$t('problemEditor.reasons.autoRetract')"
            button-class="danger"
            @run="retractProblem"
          />
          <ReasonAction
            v-else
            :action-label="$t('problem.restoreProblem')"
            :auto-reason="$t('problemEditor.reasons.autoRestoreProblem')"
            button-class="secondary"
            @run="restoreProblem"
          />
          <!-- 平台管理员：域内题目的全站公开化开关 -->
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
            button-class="secondary"
            :disabled="isExposing"
            @run="exposeProblem"
          />
        </div>
      </div>

      <div class="metadata-grid card">
        <div>
          <span>{{ $t('problem.state') }}</span>
          <strong>{{ problem.currentRevision.state }}</strong>
        </div>
        <div>
          <span>{{ $t('problem.visibility') }}</span>
          <strong>{{ $t(visibilityLabelKey) }}</strong>
        </div>
        <div>
          <span>{{ $t('problem.timeLimit') }}</span>
          <strong>{{ problem.currentRevision.timeLimitMs }} ms</strong>
        </div>
        <div>
          <span>{{ $t('problem.memoryLimit') }}</span>
          <strong>
            {{ Math.round(problem.currentRevision.memoryLimitKb / 1024) }}
            MiB
          </strong>
        </div>
        <div>
          <span>{{ $t('problem.currentRevision') }}</span>
          <strong>#{{ problem.currentRevision.revisionNo }}</strong>
        </div>
        <div>
          <span>{{ $t('problem.updatedAt') }}</span>
          <strong>{{ formatDateTime(problem.updatedAt) }}</strong>
        </div>
      </div>

      <p
        v-if="actionMessage"
        class="success-message"
      >
        {{ actionMessage }}
      </p>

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
        <MarkdownRenderer
          :source="content?.statement || $t('problem.noStatement')"
        />
        <div
          v-if="content?.inputSpec || content?.outputSpec"
          class="problem-io"
        >
          <h2 v-if="content.inputSpec">
            {{ $t('problem.input') }}
          </h2>
          <MarkdownRenderer
            v-if="content.inputSpec"
            :source="content.inputSpec"
          />
          <h2 v-if="content.outputSpec">
            {{ $t('problem.output') }}
          </h2>
          <MarkdownRenderer
            v-if="content.outputSpec"
            :source="content.outputSpec"
          />
        </div>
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
          <span :title="revision.createdBy">
            {{ actorLabel(revision.createdBy) }}
          </span>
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
    </template>
  </section>
</template>
