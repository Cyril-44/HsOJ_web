<script setup lang="ts">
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
const language = ref<'python3' | 'go' | 'cpp17'>('python3')
const teamId = ref('')
const openSource = ref<boolean | null>(null)
const source = ref('')
const disableAdvancedEditor = ref(
  localStorage.getItem('oj.submission.disableAdvancedEditor') === 'true',
)
const cppFileInput = ref<HTMLInputElement | null>(null)
const isLoading = ref(true)
const isSubmitting = ref(false)
const errorMessage = ref('')
const fileMessage = ref('')

const maxCppUploadBytes = 100 * 1024

const templates = {
  python3:
    'import sys\n\ndef main():\n    pass\n\nif __name__ == "__main__":\n    main()\n',
  go: 'package main\n\nimport "fmt"\n\nfunc main() {\n\tfmt.Println("HsOJ")\n}\n',
  cpp17:
    '#include <bits/stdc++.h>\n\nint main() {\n    std::ios::sync_with_stdio(false);\n    std::cout << "HsOJ" << std::endl;\n}\n',
}

const editorLanguage = computed(() =>
  language.value === 'cpp17'
    ? 'cpp'
    : language.value === 'python3'
      ? 'python'
      : language.value,
)
const content = computed(
  () =>
    problem.value?.currentRevision.locales.find(
      (item) => item.locale === locale.value,
    ) ?? problem.value?.currentRevision.locales[0],
)

function changeLanguage(value: 'python3' | 'go' | 'cpp17') {
  language.value = value
  if (!source.value.trim()) source.value = templates[value]
}

function persistEditorPreference() {
  localStorage.setItem(
    'oj.submission.disableAdvancedEditor',
    String(disableAdvancedEditor.value),
  )
}

async function uploadCppFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  fileMessage.value = ''
  errorMessage.value = ''

  if (!file) return
  if (!/\.cpp$/i.test(file.name)) {
    errorMessage.value = t('problemSubmit.cppExtensionOnly')
    return
  }
  if (file.size > maxCppUploadBytes) {
    errorMessage.value = t('problemSubmit.cppTooLarge', {
      size: Math.ceil(file.size / 1024),
    })
    return
  }

  try {
    source.value = await file.text()
    language.value = 'cpp17'
    fileMessage.value = t('problemSubmit.cppRead', {
      name: file.name,
      size: file.size,
    })
  } catch {
    errorMessage.value = t('problemSubmit.cppReadFailed')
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
    source.value = templates[language.value]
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
      <p
        v-if="errorMessage"
        class="error-message card"
      >
        {{ errorMessage }}
      </p>
      <p
        v-if="fileMessage"
        class="success-message"
      >
        {{ fileMessage }}
      </p>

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
            @click="cppFileInput?.click()"
          >
            {{ $t('problemSubmit.uploadCpp') }}
          </button>
          <input
            ref="cppFileInput"
            type="file"
            accept=".cpp"
            @change="uploadCppFile"
          >
          <small class="muted">{{ $t('problemSubmit.uploadCppHint') }}</small>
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
