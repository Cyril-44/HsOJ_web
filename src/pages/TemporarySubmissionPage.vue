<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { problemApi } from '../features/problem/api'
import { submissionApi } from '../features/submission/api'
import {
  pairTemporaryFiles,
  temporaryFilesReady,
  type TemporaryCaseFiles,
} from '../features/submission/temporary-files'
import type { LanguageCatalogEntry } from '../features/problem/types'
import CodeEditor from '../shared/components/CodeEditor.vue'
import { getApiErrorMessage } from '../shared/api/http'
import { useNotificationMessage } from '../shared/notifications/notifications'
const router = useRouter(),
  { t } = useI18n()
const error = useNotificationMessage('error')
const languages = ref<LanguageCatalogEntry[]>([]),
  language = ref(''),
  source = ref('')
const cases = ref<TemporaryCaseFiles[]>([]),
  busy = ref(false),
  loading = ref(true)
const timeLimitMs = ref(1000),
  memoryMiB = ref(256),
  checker = ref<'token' | 'default'>('token')
const plain = ref(
  localStorage.getItem('oj.submission.disableAdvancedEditor') === 'true',
)
const ready = computed(
  () =>
    !busy.value &&
    !loading.value &&
    Boolean(language.value) &&
    source.value.trim().length > 0 &&
    temporaryFilesReady(cases.value),
)
const languageRef = (item: LanguageCatalogEntry) =>
  item.version ? `${item.language}/${item.version}` : item.language
const editorLanguage = computed(() =>
  language.value.split('/')[0] === 'cpp' ? 'cpp' : language.value.split('/')[0],
)
async function loadLanguages() {
  loading.value = true
  try {
    languages.value = (await problemApi.languageCatalog()).items.filter(
      (item) => ['cpp', 'c', 'python', 'go'].includes(item.language),
    )
    if (!language.value)
      language.value = languages.value.some(
        (item) => languageRef(item) === 'cpp/17',
      )
        ? 'cpp/17'
        : languages.value[0]
          ? languageRef(languages.value[0])
          : ''
  } catch (cause) {
    error.value = getApiErrorMessage(cause)
  } finally {
    loading.value = false
  }
}
function chooseFiles(event: Event) {
  const input = event.target as HTMLInputElement
  try {
    cases.value = pairTemporaryFiles(Array.from(input.files ?? []), cases.value)
  } catch (cause) {
    error.value = t(
      cause instanceof Error
        ? cause.message
        : 'temporarySubmission.invalidFiles',
    )
  }
  input.value = ''
}
async function submit() {
  if (!ready.value) return
  busy.value = true
  try {
    const files: File[] = []
    const metadata = {
      language: language.value,
      source: source.value,
      timeLimitMs: timeLimitMs.value,
      memoryLimitKb: memoryMiB.value * 1024,
      checker: checker.value,
      cases: cases.value.map((item) => {
        files.push(item.input!, item.answer!)
        return {
          name: item.name,
          input: item.input!.name,
          answer: item.answer!.name,
        }
      }),
    }
    const result = await submissionApi.createTemporary(metadata, files)
    await router.push(`/submissions/${result.id}`)
  } catch (cause) {
    error.value = getApiErrorMessage(cause)
  } finally {
    busy.value = false
  }
}
onMounted(loadLanguages)
</script>
<template>
  <section class="page temporary-submission">
    <RouterLink
      class="back-link"
      to="/submissions"
    >
      ← {{ $t('nav.submissions') }}
    </RouterLink>
    <div class="page-heading">
      <h1>{{ $t('temporarySubmission.title') }}</h1>
    </div>
    <p class="muted">
      {{ $t('temporarySubmission.description') }}
    </p>
    <form
      class="temporary-options card"
      @submit.prevent="submit"
    >
      <label>{{ $t('problemSubmit.language')
      }}<select
        v-model="language"
        :disabled="loading || busy"
      >
        <option
          v-for="item in languages"
          :key="languageRef(item)"
          :value="languageRef(item)"
        >
          {{ item.displayName || languageRef(item) }}
        </option>
      </select></label>
      <label>{{ $t('problem.timeLimit') }} (ms)<input
        v-model.number="timeLimitMs"
        type="number"
        min="100"
        required
        :disabled="busy"
      ></label>
      <label>{{ $t('problem.memoryLimit') }} (MiB)<input
        v-model.number="memoryMiB"
        type="number"
        min="1"
        max="8192"
        required
        :disabled="busy"
      ></label>
      <label>{{ $t('temporarySubmission.checker')
      }}<select
        v-model="checker"
        :disabled="busy"
      >
        <option value="token">{{ $t('temporarySubmission.tokens') }}</option>
        <option value="default">
          {{ $t('temporarySubmission.defaultChecker') }}
        </option>
      </select></label>
      <button
        type="submit"
        class="primary"
        :disabled="!ready"
      >
        {{ busy ? $t('common.loading') : $t('temporarySubmission.run') }}
      </button>
    </form>
    <section class="card temporary-files">
      <div class="page-heading">
        <h2>{{ $t('temporarySubmission.testFiles') }}</h2>
        <label class="secondary upload-label">{{ $t('temporarySubmission.chooseFiles')
        }}<input
          type="file"
          multiple
          accept=".in,.out,.ans"
          :disabled="busy"
          @change="chooseFiles"
        ></label>
      </div>
      <p class="muted">
        {{ $t('temporarySubmission.fileHint') }}
      </p>
      <div class="temporary-file-list">
        <div
          v-for="(item, index) in cases"
          :key="item.name"
          class="temporary-file-row"
        >
          <strong>{{ item.name }}</strong><span>{{
            item.input?.name || $t('temporarySubmission.missingInput')
          }}</span><span>{{
            item.answer?.name || $t('temporarySubmission.missingAnswer')
          }}</span>
          <button
            type="button"
            class="secondary"
            :disabled="busy"
            :aria-label="$t('temporarySubmission.removeCase')"
            @click="cases.splice(index, 1)"
          >
            ×
          </button>
        </div>
      </div>
    </section>
    <section class="card temporary-code">
      <div class="page-heading">
        <h2>{{ $t('problem.submitCode') }}</h2>
        <label class="checkbox-label"><input
          v-model="plain"
          type="checkbox"
        >{{
          $t('problemSubmit.disableAdvancedEditor')
        }}</label>
      </div>
      <textarea
        v-if="plain"
        v-model="source"
        class="plain-code-editor"
        :disabled="busy"
        :aria-label="$t('problem.submitCode')"
        spellcheck="false"
      />
      <CodeEditor
        v-else
        v-model="source"
        :language="editorLanguage"
      />
    </section>
  </section>
</template>
<style scoped>
.temporary-options {
  display: flex;
  align-items: end;
  flex-wrap: wrap;
  gap: 16px;
  padding: 20px;
}
.temporary-options label {
  display: grid;
  gap: 6px;
  flex: 1;
  min-width: 130px;
}
.temporary-options input,
.temporary-options select {
  width: 100%;
}
.temporary-files,
.temporary-code {
  padding: 20px;
}
.temporary-files h2,
.temporary-code h2 {
  font-size: 1.1rem;
  margin: 0;
}
.upload-label {
  position: relative;
  display: inline-flex;
  cursor: pointer;
}
.upload-label input {
  position: absolute;
  width: 1px;
  height: 1px;
  opacity: 0;
}
.temporary-file-list {
  max-height: 360px;
  overflow: auto;
}
.temporary-file-row {
  display: grid;
  grid-template-columns: minmax(60px, 1fr) minmax(100px, 2fr) minmax(
      100px,
      2fr
    ) 32px;
  gap: 12px;
  align-items: center;
  padding: 10px 0;
  border-bottom: 1px solid var(--border);
  overflow-wrap: anywhere;
}
.plain-code-editor {
  width: 100%;
  min-height: 350px;
  box-sizing: border-box;
  font-family: monospace;
}
@media (max-width: 600px) {
  .temporary-file-row {
    grid-template-columns: minmax(0, 1fr) 32px;
  }
  .temporary-file-row span {
    grid-column: 1;
  }
  .temporary-file-row button {
    grid-column: 2;
    grid-row: 1;
  }
}
</style>
