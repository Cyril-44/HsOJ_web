<script setup lang="ts">
import OutputAnswerEditor from '../features/submission/components/OutputAnswerEditor.vue'
import {
  answerFiles,
  answersReady,
  type AnswerDraft,
} from '../features/submission/answer-files'
import {
  SOURCE_LIMIT,
  isDualSource,
  submissionSources,
} from '../features/problem/judge-config'
import { submissionSourceError } from '../features/submission/source-errors'
import JudgeConfigNotice from '../features/problem/components/JudgeConfigNotice.vue'
import { selectContent } from '../features/problem/statement'
import { useNotificationMessage } from '../shared/notifications/notifications'
import { NSelect } from 'naive-ui'
import { useDebouncedSearch } from '../shared/composables/useDebouncedSearch'
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { isAxiosError } from 'axios'
import { problemApi } from '../features/problem/api'
import { contestApi } from '../features/contest/api'
import { contestProblemPath } from '../features/contest/rules'
import type { ContestRules } from '../features/contest/types'
import type { ProblemDetail } from '../features/problem/types'
import { submissionApi } from '../features/submission/api'
import { teamApi } from '../features/team/api'
import type { TeamProfile } from '../features/team/types'
import CodeEditor from '../shared/components/CodeEditor.vue'
import ConfirmDialog from '../shared/components/ConfirmDialog.vue'
import LanguagePicker from '../features/problem/components/LanguagePicker.vue'
import {
  firstLanguageRef,
  isRefAllowed,
  refForFileName,
  templateFor,
} from '../features/problem/problem-languages'
import { useLanguageTemplate } from '../features/problem/use-language-template'
import { getApiErrorMessage } from '../shared/api/http'
import { useLocale } from '../shared/i18n/useLocale'
import { useDomain } from '../shared/domain/useDomain'
import { usePageTitle } from '../shared/navigation/usePageTitle'

const route = useRoute()
const router = useRouter()
const { t } = useI18n()
const { locale } = useLocale()
const { domainPath } = useDomain()
const contestId = computed(() => String(route.params.contestId ?? ''))
const contestLabel = computed(() => String(route.params.problemLabel ?? ''))
const inContest = computed(() => Boolean(contestId.value && contestLabel.value))
const currentContest = ref<ContestRules | null>(null)
const slug = computed(() =>
  inContest.value
    ? (problem.value?.slug ?? '')
    : String(route.params.slug ?? ''),
)
const problem = ref<ProblemDetail | null>(null)
usePageTitle(
  () =>
    selectContent(problem.value?.currentRevision?.branches ?? [], '')?.title,
)
const teams = ref<TeamProfile[]>([])
const languageRef = ref('')
const teamId = ref('')
const teamQuery = ref('')
let teamGeneration = 0
useDebouncedSearch(teamQuery, 300, async () => {
  const run = ++teamGeneration
  try {
    const result = await teamApi.list({ scope: 'joined', q: teamQuery.value.trim() || undefined, page: 1, pageSize: 30 })
    if (run !== teamGeneration) return
    const selected = teams.value.find((item) => item.id === teamId.value)
    teams.value = selected && !result.items.some((item) => item.id === selected.id) ? [selected, ...result.items] : result.items
  } catch (cause) { if (run === teamGeneration) errorMessage.value = getApiErrorMessage(cause) }
})

const openSource = ref<boolean | null>(null)
const outputOnly = computed(
  () => problem.value?.currentRevision.typeCode === 'output_only',
)
const answers = ref<AnswerDraft[]>([])
const answersBusy = ref(false)
const source = ref('')
const partnerSource = ref('')
const { confirmVisible, lastTemplate, switchTo, confirm, cancel } =
  useLanguageTemplate(() => problem.value, source, languageRef, partnerSource)
const dualSource = computed(() =>
  isDualSource(
    problem.value?.currentRevision.typeCode ?? '',
    problem.value?.currentRevision.typeConfig,
  ),
)
const disableAdvancedEditor = ref(
  localStorage.getItem('oj.submission.disableAdvancedEditor') === 'true',
)
const sourceFileInput = ref<HTMLInputElement | null>(null)
const partnerFileInput = ref<HTMLInputElement | null>(null)
const isLoading = ref(true)
const isSubmitting = ref(false)
const errorMessage = useNotificationMessage('error')
const fileMessage = useNotificationMessage('success')

const maxSourceUploadBytes = SOURCE_LIMIT

const editorLanguage = computed(
  () => languageRef.value.split('/')[0] || 'plaintext',
)
const canSubmit = computed(
  () =>
    (!inContest.value || currentContest.value?.permissions?.submit === true) &&
    !isLoading.value &&
    !isSubmitting.value &&
    !answersBusy.value &&
    (outputOnly.value
      ? answersReady(answers.value)
      : isRefAllowed(problem.value, languageRef.value)),
)
const content = computed(() =>
  selectContent(problem.value?.currentRevision.branches ?? [], locale.value),
)

function onLanguageRefChange(next: string) {
  switchTo(next)
}

/** 上传文件：钉死列表按扩展名对齐语言引用（不覆盖刚上传的内容）。 */
function alignLanguageToFile(name: string) {
  const next = refForFileName(problem.value, name)
  if (next && next !== languageRef.value) languageRef.value = next
}

function persistEditorPreference() {
  localStorage.setItem(
    'oj.submission.disableAdvancedEditor',
    String(disableAdvancedEditor.value),
  )
}

async function uploadSourceFile(event: Event, partner = false) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  fileMessage.value = ''
  errorMessage.value = ''

  if (!file) return
  if (file.size > maxSourceUploadBytes) {
    errorMessage.value = t('problemSubmit.sourceTooLarge', {
      size: Math.ceil(file.size / 1024),
    })
    return
  }

  try {
    const uploaded = await file.text()
    alignLanguageToFile(file.name)
    if (partner) partnerSource.value = uploaded
    else source.value = uploaded
    fileMessage.value = t('problemSubmit.sourceRead', {
      name: file.name,
      size: file.size,
    })
  } catch {
    errorMessage.value = t('problemSubmit.sourceReadFailed')
  }
}

let loadRequest = 0
async function load() {
  const request = ++loadRequest
  isLoading.value = true
  problem.value = null
  languageRef.value = ''
  errorMessage.value = ''
  try {
    const [detail, teamResult, contest] = inContest.value
      ? await Promise.all([
          contestApi
            .problem(contestId.value, contestLabel.value)
            .then((result) => result.problem),
          Promise.resolve({ items: [] as TeamProfile[] }),
          contestApi.detail(contestId.value),
        ])
      : await Promise.all([
          problemApi.detail(slug.value),
          teamApi.list({ scope: 'joined', page: 1, pageSize: 30 }),
          Promise.resolve(null),
        ])
    if (request !== loadRequest) return
    problem.value = detail
    currentContest.value = contest
    teams.value = teamResult.items
    const first = firstLanguageRef(detail) ?? ''
    languageRef.value = first
    const template = templateFor(detail, first) ?? ''
    source.value = template
    partnerSource.value = template
    lastTemplate.value = template
  } catch (error: unknown) {
    if (request === loadRequest) errorMessage.value = getApiErrorMessage(error)
  } finally {
    if (request === loadRequest) isLoading.value = false
  }
}

async function submit() {
  if (!canSubmit.value || !problem.value) return
  if (outputOnly.value) {
    isSubmitting.value = true
    errorMessage.value = ''
    try {
      const submission = inContest.value
        ? await contestApi.submitAnswers(
            contestId.value,
            { problemLabel: contestLabel.value },
            answerFiles(answers.value),
          )
        : await submissionApi.createAnswers(
            {
              problemSlug: slug.value,
              teamId: teamId.value || null,
              openSource: openSource.value,
              reason: t('submission.reasons.submit'),
            },
            answerFiles(answers.value),
          )
      await router.push(`/submissions/${submission.id}`)
    } catch (error) {
      errorMessage.value =
        error instanceof Error && error.message.startsWith('outputAnswers.')
          ? t(error.message)
          : getApiErrorMessage(error)
    } finally {
      isSubmitting.value = false
    }
    return
  }
  if (!source.value.trim()) {
    errorMessage.value = t('problemSubmit.codeRequired')
    return
  }
  if (!problem.value || isLoading.value) return
  let sources: { source: string; partnerSource?: string }
  try {
    sources = submissionSources(
      problem.value.currentRevision.typeCode,
      problem.value.currentRevision.typeConfig ?? {},
      source.value,
      partnerSource.value,
    )
  } catch (error) {
    errorMessage.value = t(
      error instanceof Error ? error.message : 'judgeConfig.sourceSize',
    )
    return
  }
  isSubmitting.value = true
  errorMessage.value = ''
  try {
    const submission = inContest.value
      ? await contestApi.submit(contestId.value, {
          problemLabel: contestLabel.value,
          language: languageRef.value,
          ...sources,
        })
      : await submissionApi.create({
          problemSlug: slug.value,
          language: languageRef.value,
          ...sources,
          teamId: teamId.value || null,
          openSource: openSource.value,
          reason: t('submission.reasons.submit'),
        })
    await router.push(`/submissions/${submission.id}`)
  } catch (error: unknown) {
    const code = isAxiosError(error)
      ? (error.response?.data as { error?: { code?: string } })?.error?.code
      : undefined
    if (code === 'unsupported_language') {
      errorMessage.value = t('problemSubmit.languageNotSupported')
    } else {
      errorMessage.value = submissionSourceError(
        error,
        sources.partnerSource !== undefined,
        t,
      )
    }
  } finally {
    isSubmitting.value = false
  }
}

const confirmDialog = ref<InstanceType<typeof ConfirmDialog> | null>(null)
watch(confirmVisible, (visible) => {
  if (visible) confirmDialog.value?.show()
})

const pickerRef = ref<InstanceType<typeof LanguagePicker> | null>(null)
function onSwitchCancel() {
  cancel()
  pickerRef.value?.reset()
}

watch([() => route.params.slug, contestId, contestLabel], load)
onMounted(load)
</script>

<template>
  <section class="page">
    <RouterLink
      class="back-link"
      :to="
        domainPath(
          inContest
            ? contestProblemPath(contestId, contestLabel)
            : `/problems/${slug}`,
        )
      "
    >
      ← {{ $t('problem.detail') }}
    </RouterLink>
    <div v-if="isLoading" class="card status-card">
      {{ $t('common.loading') }}
    </div>
    <template v-else>
      <div class="page-heading">
        <div>
          <p class="eyebrow">
            {{ problem?.slug }}
          </p>
          <h1>{{ content?.title ?? $t('problem.submitCode') }}</h1>
        </div>
        <button
          class="primary"
          type="button"
          :disabled="!canSubmit"
          @click="submit"
        >
          {{ isSubmitting ? $t('common.loading') : $t('common.submit') }}
        </button>
      </div>

      <p v-if="inContest" class="card contest-submission-notice">
        {{
          $t(
            currentContest?.format === 'csp'
              ? 'contest.resultsHidden'
              : 'contest.caseFilesHidden',
          )
        }}
      </p>
      <form class="card submit-options" @submit.prevent="submit">
        <LanguagePicker
          v-if="!outputOnly"
          ref="pickerRef"
          v-model="languageRef"
          :problem="problem"
          @change="onLanguageRefChange"
        />
        <label v-if="!inContest">
          {{ $t('problemSubmit.team') }}
          <NSelect v-model:value="teamId" filterable remote :options="[{ value: '', label: t('problemSubmit.personal') }, ...teams.map((team) => ({ value: team.id, label: team.name }))]" @search="teamQuery = $event" />
        </label>
        <label v-if="!inContest" class="checkbox-label">
          <input
            type="checkbox"
            :checked="openSource === true"
            @change="
              openSource = ($event.target as HTMLInputElement).checked
                ? true
                : null
            "
          />
          {{ $t('problemSubmit.openSource') }}
        </label>
        <label v-if="!outputOnly" class="checkbox-label">
          <input
            v-model="disableAdvancedEditor"
            type="checkbox"
            @change="persistEditorPreference"
          />
          {{ $t('problemSubmit.disableAdvancedEditor') }}
        </label>
        <div v-if="!outputOnly && !dualSource" class="cpp-upload">
          <button
            class="secondary"
            type="button"
            @click="sourceFileInput?.click()"
          >
            {{ $t('problemSubmit.uploadSource') }}
          </button>
          <input
            ref="sourceFileInput"
            type="file"
            @change="uploadSourceFile($event)"
          />
          <small class="muted"
            >{{ $t('problemSubmit.uploadSourceHint') }}
          </small>
        </div>
        <p v-if="!inContest" class="muted">
          {{ $t('problemSubmit.openSourceHint') }}
        </p>
      </form>
      <JudgeConfigNotice
        v-if="problem"
        :type="problem.currentRevision.typeCode"
        :config="problem.currentRevision.typeConfig ?? {}"
      />
      <OutputAnswerEditor
        v-if="outputOnly"
        :key="slug"
        v-model="answers"
        class="card"
        :names="problem?.submissionFiles ?? []"
        :disabled="isSubmitting"
        @busy="answersBusy = $event"
      />
      <div v-else class="submission-editors" :class="{ dual: dualSource }">
        <section class="card editor-card">
          <h2 v-if="dualSource">
            {{ $t('judgeConfig.mainProgram') }}
          </h2>
          <CodeEditor
            v-if="!disableAdvancedEditor"
            v-model="source"
            :language="editorLanguage"
          />
          <textarea
            v-else
            v-model="source"
            class="plain-code-editor"
            spellcheck="false"
            :aria-label="
              dualSource
                ? $t('judgeConfig.mainProgram')
                : $t('problem.submitCode')
            "
          />
        </section>
        <section v-if="dualSource" class="card editor-card">
          <h2>{{ $t('judgeConfig.partnerProgram') }}</h2>
          <CodeEditor
            v-if="!disableAdvancedEditor"
            v-model="partnerSource"
            :language="editorLanguage"
          />
          <textarea
            v-else
            v-model="partnerSource"
            class="plain-code-editor"
            spellcheck="false"
            :aria-label="$t('judgeConfig.partnerProgram')"
          />
        </section>
      </div>

      <!-- 双源通信题：两份源程序的上传按钮统一放在编辑器下方 -->
      <div v-if="dualSource" class="card dual-upload">
        <div class="cpp-upload">
          <button
            class="secondary"
            type="button"
            @click="sourceFileInput?.click()"
          >
            {{ $t('problemSubmit.uploadSource') }} ·
            {{ $t('judgeConfig.mainProgram') }}
          </button>
          <input
            ref="sourceFileInput"
            type="file"
            @change="uploadSourceFile($event)"
          />
        </div>
        <div class="cpp-upload">
          <button
            class="secondary"
            type="button"
            @click="partnerFileInput?.click()"
          >
            {{ $t('problemSubmit.uploadSource') }} ·
            {{ $t('judgeConfig.partnerProgram') }}
          </button>
          <input
            ref="partnerFileInput"
            type="file"
            @change="uploadSourceFile($event, true)"
          />
        </div>
        <small class="muted">{{ $t('problemSubmit.uploadSourceHint') }}</small>
      </div>

      <!-- 切换语言且已有修改：确认替换为对应模板 -->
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
.dual-upload {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 16px;
}
.submission-editors {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 16px;
}
.submission-editors.dual {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.editor-card {
  min-width: 0;
}
@media (max-width: 800px) {
  .submission-editors.dual {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
