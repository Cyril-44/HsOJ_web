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
import { useDomain } from '../shared/domain/useDomain'
import { usePageTitle } from '../shared/navigation/usePageTitle'

const route = useRoute()
const { locale } = useLocale()
const { domainPath } = useDomain()
const contestId = computed(() => String(route.params.contestId ?? ''))
const contestLabel = computed(() => String(route.params.problemLabel ?? ''))
const inContest = computed(() => Boolean(contestId.value && contestLabel.value))
const problem = ref<ProblemDetail | null>(null)
const contest = ref<ContestRules | null>(null)
const loading = ref(true)
const error = ref('')
const editor = ref<InstanceType<typeof ProblemSubmissionEditor> | null>(null)
const content = computed(() =>
  selectContent(problem.value?.currentRevision.branches ?? [], locale.value),
)
const requestKey = computed(() =>
  [route.params.slug, contestId.value, contestLabel.value].join('/'),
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
    const [detail, rules] = inContest.value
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
        domainPath(
          inContest
            ? contestProblemPath(contestId, contestLabel)
            : `/problems/${route.params.slug}`,
        )
      "
    >
      ← {{ $t('problem.detail') }}
    </RouterLink>
    <div
      v-if="loading"
      class="card status-card"
    >
      {{ $t('common.loading') }}
    </div>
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
          <p class="eyebrow">
            {{ problem.slug }}
          </p>
          <h1>{{ content?.title ?? $t('problem.submitCode') }}</h1>
        </div>
        <button
          class="primary"
          type="button"
          :disabled="!editor?.canSubmit"
          @click="editor?.submit()"
        >
          {{
            editor?.isSubmitting ? $t('common.loading') : $t('common.submit')
          }}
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
