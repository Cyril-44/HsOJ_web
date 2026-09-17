<script setup lang="ts">
import {
  defaultSourceLanguage,
  sourceTemplates,
  languageForFile,
  sourceForLanguage,
  type SourceLanguage,
} from '../features/submission/source-language'
import { selectContent } from '../features/problem/statement'
import { useNotificationMessage } from '../shared/notifications/notifications'
import { computed, onMounted, ref } from 'vue'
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
const disableAdvancedEditor = ref(
  localStorage.getItem('oj.submission.disableAdvancedEditor') === 'true',
)
const sourceFileInput = ref<HTMLInputElement | null>(null)
const isLoading = ref(true)
const isSubmitting = ref(false)
const errorMessage = useNotificationMessage('error')
const fileMessage = useNotificationMessage('success')

const maxSourceUploadBytes = 100 * 1024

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
  source.value = sourceForLanguage(source.value, language.value, value)
  language.value = value
}

function persistEditorPreference() {
  localStorage.setItem(
    'oj.submission.disableAdvancedEditor',
    String(disableAdvancedEditor.value),
  )
}

async function uploadSourceFile(event: Event) {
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
    source.value = await file.text()
    language.value = languageForFile(file.name, language.value)
    fileMessage.value = t('problemSubmit.sourceRead', {
      name: file.name,
      size: file.size,
    })
  } catch {
    errorMessage.value = t('problemSubmit.sourceReadFailed')
  }
}

async function load() {
  isLoading.value = true
  errorMessage.value = ''
  try {
    const [detail, teamResult] = await Promise.all([
      problemApi.detail(slug.value),
      teamApi.list(),
    ])
    problem.value = detail
    teams.value = teamResult.items
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    isLoading.value = false
  }
}

async function submit() {
  if (!source.value.trim()) {
    errorMessage.value = t('problemSubmit.codeRequired')
    return
  }
  isSubmitting.value = true
  errorMessage.value = ''
  try {
    const submission = await submissionApi.create({
      problemSlug: slug.value,
      language: language.value,
      source: source.value,
      teamId: teamId.value || null,
      openSource: openSource.value,
      reason: t('submission.reasons.submit'),
    })
    await router.push(`/submissions/${submission.id}`)
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(
      error,
      t('problemSubmit.submitFailed'),
    )
  } finally {
    isSubmitting.value = false
  }
}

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
            @change="uploadSourceFile"
          >
          <small class="muted">{{ $t('problemSubmit.uploadSourceHint') }}</small>
        </div>
        <p class="muted">
          {{ $t('problemSubmit.openSourceHint') }}
        </p>
      </form>
      <div class="card editor-card">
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
          :aria-label="$t('problem.submitCode')"
        />
      </div>
    </template>
  </section>
</template>
