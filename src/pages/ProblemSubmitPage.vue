<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { problemApi } from '../features/problem/api'
import { contestApi } from '../features/contest/api'
import { contestProblemPath } from '../features/contest/rules'
import type { ContestRules } from '../features/contest/types'
import type { ProblemDetail } from '../features/problem/types'
import { selectContent } from '../features/problem/statement'
import ProblemSubmissionEditor from '../features/submission/components/ProblemSubmissionEditor.vue'
import { getApiErrorMessage } from '../shared/api/http'
import { useLocale } from '../shared/i18n/useLocale'
import { useWorkspace } from '../shared/domain/useWorkspace'
import { usePageTitle } from '../shared/navigation/usePageTitle'

const route = useRoute()
const { locale } = useLocale()
const { workspacePath } = useWorkspace()
const contestId = computed(() => String(route.params.contestId ?? ''))
const virtualId = computed(() => String(route.params.virtualId ?? ''))
const contestLabel = computed(() => String(route.params.problemLabel ?? ''))
const inContest = computed(() => Boolean(contestId.value && contestLabel.value))
const inVirtual = computed(() => Boolean(contestId.value && virtualId.value && contestLabel.value))
const problem = ref<ProblemDetail | null>(null)
const contest = ref<ContestRules | null>(null)
const loading = ref(true)
const error = ref('')
const editor = ref<InstanceType<typeof ProblemSubmissionEditor> | null>(null)
const content = computed(() =>
  selectContent(problem.value?.currentRevision.branches ?? [], locale.value),
)
const requestKey = computed(() =>
  [route.params.slug, contestId.value, virtualId.value, contestLabel.value].join('/'),
)
usePageTitle(() => content.value?.title)
let generation = 0
async function load() {
  const run = ++generation
  loading.value = true
  problem.value = null
  contest.value = null
  error.value = ''
  try {
    const [detail, rules] = inVirtual.value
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
        : [await problemApi.detail(String(route.params.slug ?? '')), null]
    if (run !== generation) return
    problem.value = detail
    contest.value = rules
  } catch (cause) {
    if (run === generation) error.value = getApiErrorMessage(cause)
  } finally {
    if (run === generation) loading.value = false
  }
}
watch(requestKey, load)
onMounted(load)
onBeforeUnmount(() => {
  generation++
})
</script>

<template>
  <section class="page problem-submit-page">
    <RouterLink
      class="back-link"
      :to="
        workspacePath(
          inContest
            ? contestProblemPath(contestId, contestLabel, false, virtualId)
            : `/problems/${route.params.slug}`,
        )
      "
    >
      ← {{ $t('problem.detail') }}
    </RouterLink>
    <template v-if="loading" />
    <div
      v-else-if="error || !problem"
      class="card status-card"
      role="alert"
    >
      {{ error }}
      <button
        class="secondary"
        type="button"
        @click="load"
      >
        {{ $t('common.retry') }}
      </button>
    </div>
    <template v-else>
      <div class="page-heading">
        <div>
          <h1>{{ content?.title ?? $t('problem.submitCode') }}</h1>
          <p class="muted mono">{{ problem.slug }}</p>
        </div>
        <button
          class="primary"
          type="button"
          :disabled="!editor?.canSubmit"
          :aria-busy="editor?.isSubmitting || undefined"
          @click="editor?.submit()"
        >
          {{ $t('common.submit') }}
        </button>
      </div>
      <p
        v-if="inContest"
        class="contest-submission-notice"
      >
        {{
          $t(
            contest?.format === 'csp'
              ? 'contest.resultsHidden'
              : 'contest.caseFilesHidden',
          )
        }}
      </p>
      <ProblemSubmissionEditor
        :key="requestKey"
        ref="editor"
        :problem="problem"
        :contest="contest"
        :contest-id="contestId"
        :virtual-id="virtualId"
        :contest-label="contestLabel"
      />
    </template>
  </section>
</template>

<style scoped>
.problem-submit-page {
  display: grid;
  gap: 12px;
  min-width: 0;
}
.page-heading {
  gap: 12px;
}
.page-heading h1 {
  margin: 4px 0 0;
  font-size: 1.5rem;
}
.contest-submission-notice {
  margin: 0;
  padding: 8px 12px;
  border-left: 3px solid var(--primary);
  background: var(--primary-soft);
  color: var(--text);
  font-size: 13px;
}
</style>
