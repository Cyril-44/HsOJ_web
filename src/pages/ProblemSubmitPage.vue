<script setup lang="ts">
import {
  SOURCE_LIMIT,
  isDualSource,
  submissionSources,
} from '../features/problem/judge-config'
import { submissionSourceError } from '../features/submission/source-errors'
import JudgeConfigNotice from '../features/problem/components/JudgeConfigNotice.vue'
import {
  defaultSourceLanguage,
  sourceTemplates,
  languageForFile,
  sourceForLanguage,
  type SourceLanguage,
} from '../features/submission/source-language'
import { selectContent } from '../features/problem/statement'
import { useNotificationMessage } from '../shared/notifications/notifications'
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { problemApi } from '../features/problem/api'
import type { ProblemDetail } from '../features/problem/types'
import { submissionApi } from '../features/submission/api'
import { teamApi } from '../features/team/api'
import type { TeamProfile } from '../features/team/types'
import CodeEditor from '../shared/components/CodeEditor.vue'
import { getApiErrorMessage } from '../shared/api/http'
import { useLocale } from '../shared/i18n/useLocale'
import { useDomain } from '../shared/domain/useDomain'

const route = useRoute()
const router = useRouter()
const { t } = useI18n()
const { locale } = useLocale()
const { domainPath } = useDomain()
const slug = computed(() => String(route.params.slug ?? ''))
const problem = ref<ProblemDetail | null>(null)
const teams = ref<TeamProfile[]>([])
const language = ref<SourceLanguage>(defaultSourceLanguage)
const teamId = ref('')
const openSource = ref<boolean | null>(null)
const source = ref(sourceTemplates[defaultSourceLanguage])
const partnerSource = ref(sourceTemplates[defaultSourceLanguage])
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
const isLoading = ref(true)
const isSubmitting = ref(false)
const errorMessage = useNotificationMessage('error')
const fileMessage = useNotificationMessage('success')

const maxSourceUploadBytes = SOURCE_LIMIT

const editorLanguage = computed(() =>
  language.value === 'cpp17'
    ? 'cpp'
    : language.value === 'python3'
      ? 'python'
      : language.value,
)
const content = computed(() =>
  selectContent(problem.value?.currentRevision.locales ?? [], locale.value),
)

function changeLanguage(value: 'python3' | 'go' | 'cpp17') {
  partnerSource.value = sourceForLanguage(
    partnerSource.value,
    language.value,
    value,
  )
  source.value = sourceForLanguage(source.value, language.value, value)
  language.value = value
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
    changeLanguage(languageForFile(file.name, language.value))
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
  errorMessage.value = ''
  try {
    const [detail, teamResult] = await Promise.all([
      problemApi.detail(slug.value),
      teamApi.list(),
    ])
    if (request !== loadRequest) return
    problem.value = detail
    teams.value = teamResult.items
  } catch (error: unknown) {
    if (request === loadRequest) errorMessage.value = getApiErrorMessage(error)
  } finally {
    if (request === loadRequest) isLoading.value = false
  }
}

async function submit() {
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
    const submission = await submissionApi.create({
      problemSlug: slug.value,
      language: language.value,
      ...sources,
      teamId: teamId.value || null,
      openSource: openSource.value,
      reason: t('submission.reasons.submit'),
    })
    await router.push(`/submissions/${submission.id}`)
  } catch (error: unknown) {
    errorMessage.value = submissionSourceError(
      error,
      sources.partnerSource !== undefined,
      t,
    )
  } finally {
    isSubmitting.value = false
  }
}

watch(slug, load)
onMounted(load)
</script>

<template>
  <section class="page">
    <RouterLink
      class="back-link"
      :to="domainPath(`/problems/${slug}`)"
    >
      ← {{ $t('problem.detail') }}
    </RouterLink>
    <div
      v-if="isLoading"
      class="card status-card"
    >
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
          :disabled="isSubmitting"
          @click="submit"
        >
          {{ isSubmitting ? $t('common.loading') : $t('common.submit') }}
        </button>
      </div>

      <form
        class="card submit-options"
        @submit.prevent="submit"
      >
        <label>
          {{ $t('problemSubmit.language') }}
          <select
            :value="language"
            @change="
              changeLanguage(
                ($event.target as HTMLSelectElement).value as
                  'python3' | 'go' | 'cpp17',
              )
            "
          >
            <option value="python3">Python 3</option>
            <option value="go">Go</option>
            <option value="cpp17">C++ 17</option>
          </select>
        </label>
        <label>
          {{ $t('problemSubmit.team') }}
          <select v-model="teamId">
            <option value="">{{ $t('problemSubmit.personal') }}</option>
            <option
              v-for="team in teams"
              :key="team.id"
              :value="team.id"
            >
              {{ team.name }}
            </option>
          </select>
        </label>
        <label class="checkbox-label">
          <input
            type="checkbox"
            :checked="openSource === true"
            @change="
              openSource = ($event.target as HTMLInputElement).checked
                ? true
                : null
            "
          >
          {{ $t('problemSubmit.openSource') }}
        </label>
        <label class="checkbox-label">
          <input
            v-model="disableAdvancedEditor"
            type="checkbox"
            @change="persistEditorPreference"
          >
          {{ $t('problemSubmit.disableAdvancedEditor') }}
        </label>
        <div class="cpp-upload">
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
          >
          <small class="muted">{{
            $t('problemSubmit.uploadSourceHint')
          }}</small>
        </div>
        <p class="muted">
          {{ $t('problemSubmit.openSourceHint') }}
        </p>
      </form>
      <JudgeConfigNotice
        v-if="problem"
        :type="problem.currentRevision.typeCode"
        :config="problem.currentRevision.typeConfig ?? {}"
      />
      <div
        class="submission-editors"
        :class="{ dual: dualSource }"
      >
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
        <section
          v-if="dualSource"
          class="card editor-card"
        >
          <h2>{{ $t('judgeConfig.partnerProgram') }}</h2>
          <label>{{ $t('problemSubmit.uploadSource')
          }}<input
            type="file"
            @change="uploadSourceFile($event, true)"
          ></label>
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
    </template>
  </section>
</template>

<style scoped>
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
