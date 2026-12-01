<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { NModal, NSpin } from 'naive-ui'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { fileApi } from '../features/file/api'
import FileImportDomainLinks from '../features/file/FileImportDomainLinks.vue'
import { useAuthStore } from '../features/auth/stores/auth'
import { problemApi } from '../features/problem/api'
import { resolvePreferredLanguageRef } from '../features/problem/problem-languages'
import { submissionApi } from '../features/submission/api'
import {
  loadPreferredSubmissionLanguage,
  savePreferredSubmissionLanguage,
} from '../features/submission/submission-language'
import {
  pairTemporaryFiles,
  temporaryFilesReady,
  isTemporaryData,
  isTemporarySource,
  mergeTemporaryFiles,
  TEMPORARY_MAX_BYTES,
  type TemporaryUploadedFile,
} from '../features/submission/temporary-files'
import type { LanguageCatalogEntry } from '../features/problem/types'
import LanguagePicker from '../features/problem/components/LanguagePicker.vue'
import CodeEditor from '../shared/components/CodeEditor.vue'
import { createIdempotencyKey, getApiErrorMessage } from '../shared/api/http'
import { useNotificationMessage } from '../shared/notifications/notifications'
const route = useRoute()
const router = useRouter(),
  { t } = useI18n()
const auth = useAuthStore()
const error = useNotificationMessage('error')
const languages = ref<LanguageCatalogEntry[]>([]),
  language = ref('')
const typeCode = ref<'traditional' | 'interactive'>('traditional')
const files = ref<TemporaryUploadedFile[]>([]),
  source = ref(''),
  sourceName = ref(''),
  selectedId = ref('')
const pendingFiles = ref<File[]>([])
const initializing = ref(Boolean(route.query.fork)),
  forkFailed = ref(false),
  editOpen = ref(false),
  editBusy = ref(false),
  editText = ref(''),
  editFile = ref<TemporaryUploadedFile | null>(null)
let forkGeneration = 0
const forkKeys = new Map<string, string>()
const forkId = computed(() =>
  typeof route.query.fork === 'string' ? route.query.fork : '',
)

let previousPayload = '',
  submitKey = ''
const busy = ref(false),
  uploading = ref(false),
  loading = ref(true)
const timeLimitMs = ref(1000),
  memoryMiB = ref(256)
const linkOpen = ref(false),
  links = ref(''),
  fileInput = ref<HTMLInputElement | null>(null)
const uploadPercent = ref<number | null>(null)
const importingLinks = ref(false)
const uploadStatus = computed(() =>
  importingLinks.value
    ? t('temporarySubmission.importingLinks')
    : uploadPercent.value === 100
      ? t('temporarySubmission.processingFiles')
      : t('temporarySubmission.uploadingFiles'),
)
const advanced = ref(
  localStorage.getItem('oj.submission.disableAdvancedEditor') !== 'true',
)
watch(advanced, (enabled) =>
  localStorage.setItem('oj.submission.disableAdvancedEditor', String(!enabled)),
)
const selected = computed(() =>
  files.value.find((item) => item.fileId === selectedId.value),
)
const editingSource = computed(() => !selected.value)
const sourceBytes = computed(
  () => new TextEncoder().encode(source.value).length,
)
let sourceVersion = 0
watch(
  source,
  () => {
    sourceVersion++
  },
  { flush: 'sync' },
)
const special = computed(() =>
  files.value.some((item) => item.name === 'checker.cpp'),
)
const hasInteractor = computed(() =>
  files.value.some((item) => item.name === 'interactor.cpp'),
)
const cases = computed(() =>
  pairTemporaryFiles(files.value.filter((item) => isTemporaryData(item.name))),
)
const ready = computed(
  () =>
    !busy.value &&
    !initializing.value &&
    !uploading.value &&
    pendingFiles.value.length === 0 &&
    !loading.value &&
    Boolean(language.value) &&
    Boolean(source.value.trim()) &&
    sourceBytes.value <= 1048576 &&
    sourceBytes.value + files.value.reduce((sum, file) => sum + file.size, 0) <=
      TEMPORARY_MAX_BYTES &&
    temporaryFilesReady(cases.value, typeCode.value === 'interactive') &&
    (typeCode.value === 'interactive'
      ? hasInteractor.value
      : !hasInteractor.value),
)
const editorLanguage = computed(() =>
  editingSource.value
    ? language.value.split('/')[0]
    : selected.value?.name.endsWith('.cpp')
      ? 'cpp'
      : 'plaintext',
)
async function loadLanguages() {
  loading.value = true
  try {
    languages.value = (await problemApi.languageCatalog()).items
    if (!language.value) {
      const remembered = resolvePreferredLanguageRef(
        { languages: languages.value },
        loadPreferredSubmissionLanguage(auth.user?.id),
      )
      language.value =
        remembered ??
        (languages.value.some(
          (item) => item.language === 'cpp' && item.version === '17',
        )
          ? 'cpp/17'
          : languages.value[0]
            ? [languages.value[0].language, languages.value[0].version]
                .filter(Boolean)
                .join('/')
            : '')
    }
  } catch (cause) {
    error.value = getApiErrorMessage(cause)
  } finally {
    loading.value = false
  }
}
async function upload(localFiles: File[] = [], urls: { url: string }[] = []) {
  if (uploading.value || busy.value || initializing.value) return false
  const generation = forkGeneration,
    version = sourceVersion
  uploading.value = true
  uploadPercent.value = null
  importingLinks.value = urls.length > 0
  try {
    const codeFiles = localFiles.filter(
      (item) => isTemporarySource(item.name) && !/\.zip$/i.test(item.name),
    )
    if (codeFiles.length > 1) throw new Error('temporarySubmission.oneSource')
    const readSource = async (file: Blob) => {
      if (file.size > 1048576)
        throw new Error('temporarySubmission.sourceTooLarge')
      return new TextDecoder('utf-8', { fatal: true }).decode(
        await file.arrayBuffer(),
      )
    }
    let imported = codeFiles[0]
      ? { name: codeFiles[0].name, text: await readSource(codeFiles[0]) }
      : undefined
    const staged = localFiles.filter((item) => !codeFiles.includes(item))
    const result =
      staged.length || urls.length
        ? await submissionApi.uploadTemporaryFiles(staged, urls, (percent) => {
            if (generation === forkGeneration) uploadPercent.value = percent
          })
        : { items: [] as TemporaryUploadedFile[] }
    if (generation !== forkGeneration) return false
    const remoteSources = result.items.filter((item) =>
      isTemporarySource(item.name),
    )
    if (remoteSources.length + codeFiles.length > 1)
      throw new Error('temporarySubmission.oneSource')
    if (remoteSources[0]) {
      const file = remoteSources[0]
      if (file.size > 1048576)
        throw new Error('temporarySubmission.sourceTooLarge')
      imported = {
        name: file.name,
        text: file.truncated
          ? await readSource(await fileApi.blob(file.fileId))
          : file.preview,
      }
    }
    if (generation !== forkGeneration) return false
    const dataFiles = result.items.filter(
      (item) => !isTemporarySource(item.name),
    )
    const next = mergeTemporaryFiles(files.value, dataFiles)
    files.value = next
    // An import must not overwrite code typed while its request was pending.
    if (imported && version === sourceVersion) {
      source.value = imported.text
      sourceName.value = imported.name
      selectedId.value = ''
    } else if (dataFiles.length) selectedId.value = dataFiles[0]!.fileId
    if (localFiles.length) pendingFiles.value = []
    linkOpen.value = false
    links.value = ''
    return true
  } catch (cause) {
    if (generation !== forkGeneration) return false
    error.value =
      cause instanceof TypeError
        ? t('fork.textOnly')
        : cause instanceof Error &&
            cause.message.startsWith('temporarySubmission.')
          ? t(cause.message)
          : getApiErrorMessage(cause)
    return false
  } finally {
    if (generation === forkGeneration) uploading.value = false
  }
}
async function chooseFiles(event: Event) {
  const input = event.target as HTMLInputElement
  const pending = Array.from(input.files ?? [])
  input.value = ''
  if (pending.length) {
    pendingFiles.value = pending
    await upload(pending)
  }
}
function removeFile(id: string) {
  files.value = files.value.filter((item) => item.fileId !== id)
  if (selectedId.value === id) selectedId.value = ''
}
async function submit() {
  if (!ready.value) return
  busy.value = true
  try {
    const metadata = {
      typeCode: typeCode.value,
      language: language.value,
      source: source.value,
      timeLimitMs: timeLimitMs.value,
      memoryLimitKb: memoryMiB.value * 1024,
      files: files.value.map(({ name, fileId }) => ({ name, fileId })),
    }
    const payload = JSON.stringify(metadata)
    if (payload !== previousPayload) {
      previousPayload = payload
      submitKey = createIdempotencyKey()
    }
    const result = await submissionApi.createTemporary(metadata, submitKey)
    savePreferredSubmissionLanguage(auth.user?.id, language.value)
    await router.push(`/submissions/${result.id}`)
  } catch (cause) {
    error.value = getApiErrorMessage(cause)
  } finally {
    busy.value = false
  }
}
async function loadFork() {
  const id = forkId.value,
    generation = ++forkGeneration
  if (!id) {
    initializing.value = false
    return
  }
  initializing.value = true
  forkFailed.value = false
  try {
    if (!forkKeys.has(id)) forkKeys.set(id, createIdempotencyKey())
    const result = await submissionApi.forkTemporary(id, forkKeys.get(id)!)
    if (generation !== forkGeneration) return
    typeCode.value = result.typeCode
    language.value = result.language
    timeLimitMs.value = result.timeLimitMs
    memoryMiB.value = result.memoryLimitKb / 1024
    files.value = result.files
    source.value = ''
    sourceName.value = ''
    selectedId.value = result.files[0]?.fileId ?? ''
  } catch (cause) {
    if (generation === forkGeneration) {
      forkFailed.value = true
      error.value = getApiErrorMessage(cause)
    }
  } finally {
    if (generation === forkGeneration) initializing.value = false
  }
}
async function editSelected() {
  const file = selected.value
  const generation = forkGeneration
  if (!file || file.size > 1048576 || editBusy.value || uploading.value) return
  editBusy.value = true
  try {
    const blob = await fileApi.blob(file.fileId)
    if (blob.size > 1048576) throw new Error(t('fork.largeFile'))
    const text = new TextDecoder('utf-8', { fatal: true }).decode(
      await blob.arrayBuffer(),
    )
    if (generation !== forkGeneration || selected.value?.fileId !== file.fileId)
      return
    editFile.value = file
    editText.value = text
    editOpen.value = true
  } catch (cause) {
    if (generation !== forkGeneration) return
    error.value =
      cause instanceof TypeError
        ? t('fork.textOnly')
        : getApiErrorMessage(cause)
  } finally {
    if (generation === forkGeneration) editBusy.value = false
  }
}
async function saveEditedFile() {
  if (
    !editFile.value ||
    new TextEncoder().encode(editText.value).length > 1048576
  ) {
    error.value = t('fork.largeFile')
    return
  }
  const file = new File([editText.value], editFile.value.name, {
    type: 'text/plain',
  })
  if (await upload([file])) editOpen.value = false
}
watch(forkId, () => {
  editOpen.value = false
  editBusy.value = false
  uploading.value = false
  pendingFiles.value = []
  files.value = []
  source.value = ''
  sourceName.value = ''
  selectedId.value = ''
  void loadFork()
})
onBeforeUnmount(() => {
  forkGeneration++
})
onMounted(() => {
  void loadLanguages()
  void loadFork()
})
</script>
<template>
  <section
    class="page temporary-submission"
    :aria-busy="initializing"
  >
    <Teleport to="body">
      <div
        v-if="initializing"
        class="fork-loading-overlay"
        role="status"
        aria-live="polite"
        @wheel.prevent
        @touchmove.prevent
      >
        <NSpin size="large" />
        <strong>{{ $t('fork.copying') }}</strong>
      </div>
    </Teleport>
    <div :inert="initializing || undefined">
      <RouterLink
        class="back-link"
        to="/submissions"
      >
        ← {{ $t('nav.submissions') }}
      </RouterLink>
      <h1>{{ $t('temporarySubmission.title') }}</h1>
      <p class="muted">
        {{ $t('temporarySubmission.description') }}
      </p>
      <p
        v-if="forkId"
        class="muted"
        role="status"
      >
        {{ initializing ? $t('fork.copying') : $t('fork.temporaryHint') }}
        <button
          v-if="forkFailed"
          class="secondary"
          type="button"
          @click="loadFork"
        >
          {{ $t('common.retry') }}
        </button>
      </p>
      <form
        class="temporary-workspace card"
        @submit.prevent="submit"
      >
        <div class="execution-options">
          <label>{{ $t('temporarySubmission.format')
          }}<select
            v-model="typeCode"
            :disabled="busy || uploading || initializing"
          >
            <option value="traditional">
              {{ $t('temporarySubmission.traditional') }}
            </option>
            <option value="interactive">
              {{ $t('temporarySubmission.interactive') }}
            </option>
          </select></label>
          <label>{{ $t('problem.timeLimit') }} (ms)<input
            v-model.number="timeLimitMs"
            type="number"
            min="100"
            required
            :disabled="busy || initializing"
          ></label>
          <label>{{ $t('problem.memoryLimit') }} (MiB)<input
            v-model.number="memoryMiB"
            type="number"
            min="1"
            max="8192"
            required
            :disabled="busy || initializing"
          ></label>
          <span class="comparison-label">{{ $t('temporarySubmission.checker') }}：{{
            special
              ? $t('judgeConfig.special')
              : typeCode === 'interactive'
                ? $t('temporarySubmission.interactorJudges')
                : $t('judgeConfig.default')
          }}</span>
        </div>
        <div class="submission-toolbar">
          <div class="toolbar-row">
            <LanguagePicker
              v-model="language"
              :problem="{ languages }"
              :disabled="busy || loading || initializing"
              @change="language = $event"
            />
            <span class="submission-domain">{{ $t('problemSubmit.submissionDomain') }}：{{
              $t('temporarySubmission.personal')
            }}</span>
            <button
              type="button"
              class="secondary"
              :disabled="busy || uploading || initializing"
              :aria-busy="uploading || undefined"
              @click="fileInput?.click()"
            >
              {{ $t('temporarySubmission.chooseFiles') }}
            </button>
            <button
              type="button"
              class="secondary"
              :disabled="busy || uploading || initializing"
              @click="linkOpen = true"
            >
              {{ $t('temporarySubmission.fromLink') }}
            </button>
            <input
              ref="fileInput"
              type="file"
              multiple
              hidden
              :disabled="busy || uploading || initializing"
              @change="chooseFiles"
            >
          </div>
          <div class="toolbar-row">
            <span class="private-label">{{
              $t('temporarySubmission.private')
            }}</span>
            <label class="checkbox-label"><input
              v-model="advanced"
              type="checkbox"
            >{{
              $t('temporarySubmission.loadEditor')
            }}</label>
            <button
              type="submit"
              class="primary submit-button"
              :disabled="!ready"
              :aria-busy="busy || undefined"
            >
              {{ $t('temporarySubmission.run') }}
            </button>
          </div>
        </div>
        <div class="file-workspace">
          <aside class="uploaded-files">
            <div
              v-if="uploading && !linkOpen && !editOpen"
              class="import-progress"
              role="status"
              aria-live="polite"
            >
              <span>{{ uploadStatus }}</span>
              <progress
                :aria-label="$t('temporarySubmission.uploadProgress')"
                max="100"
                :value="uploadPercent !== null && uploadPercent < 100 ? uploadPercent : undefined"
              />
            </div>
            <h2>
              {{ $t('temporarySubmission.testFiles') }}
              <span>{{ cases.length }}</span>
            </h2>
            <button
              type="button"
              class="file-name source-entry"
              :class="{ active: editingSource }"
              @click="selectedId = ''"
            >
              <span>{{ $t('problem.submitCode') }}</span><small>{{
                sourceName || $t('temporarySubmission.sourceEditable')
              }}</small>
            </button>
            <p
              v-if="!files.length"
              class="muted"
            >
              {{ $t('temporarySubmission.fileHint') }}
            </p>
            <div
              v-if="pendingFiles.length"
              class="pending-files"
              aria-live="polite"
            >
              <small>{{
                uploading
                  ? $t('temporarySubmission.uploadingFiles')
                  : $t('temporarySubmission.pendingFiles')
              }}</small>
              <span
                v-for="file in pendingFiles"
                :key="file.name"
              >{{
                file.name
              }}</span>
              <button
                v-if="!uploading"
                type="button"
                class="secondary"
                :disabled="busy || initializing"
                @click="upload(pendingFiles)"
              >
                {{ $t('common.retry') }}
              </button>
            </div>
            <div
              v-for="item in files"
              :key="item.fileId"
              class="uploaded-file"
              :class="{ active: selectedId === item.fileId }"
            >
              <button
                type="button"
                class="file-name"
                @click="selectedId = item.fileId"
              >
                <span>{{ item.name }}</span><small>{{ item.size.toLocaleString() }} B</small>
              </button>
              <button
                type="button"
                class="remove-file"
                :disabled="busy || uploading || initializing"
                :aria-label="$t('temporarySubmission.removeCase')"
                @click="removeFile(item.fileId)"
              >
                ×
              </button>
            </div>
          </aside>
          <section class="file-preview">
            <div class="preview-heading">
              <button
                type="button"
                class="source-tab"
                :class="{ active: editingSource }"
                @click="selectedId = ''"
              >
                {{ $t('problem.submitCode') }}
              </button>
              <span>{{
                selected?.name ||
                  sourceName ||
                  $t('temporarySubmission.sourceFile')
              }}</span>
              <span
                v-if="selected?.truncated"
                class="muted"
              >{{
                $t('temporarySubmission.truncated')
              }}</span>
            </div>
            <div
              v-if="forkId && selected"
              class="file-edit-action"
            >
              <button
                type="button"
                class="secondary"
                :disabled="
                  busy ||
                    uploading ||
                    initializing ||
                    editBusy ||
                    pendingFiles.length > 0 ||
                    selected.size > 1048576
                "
                :title="
                  selected.size > 1048576 ? $t('fork.largeFile') : undefined
                "
                :aria-busy="editBusy || undefined"
                @click="editSelected"
              >
                {{ $t('fork.editFile') }}
              </button>
            </div>
            <template v-if="editingSource">
              <CodeEditor
                v-if="advanced"
                v-model="source"
                :language="editorLanguage"
                :read-only="busy || initializing"
                :label="$t('problem.submitCode')"
              />
              <textarea
                v-else
                v-model="source"
                class="temporary-code-editor"
                :aria-label="$t('problem.submitCode')"
                :disabled="busy || initializing"
                spellcheck="false"
              />
              <p
                v-if="sourceBytes > 1048576"
                class="source-error"
                role="alert"
              >
                {{ $t('temporarySubmission.sourceTooLarge') }}
              </p>
            </template>
            <template v-else>
              <CodeEditor
                v-if="advanced && selected"
                :key="selected.fileId"
                :model-value="selected.preview"
                :language="editorLanguage"
                read-only
                :label="$t('temporarySubmission.preview')"
              />
              <pre
                v-else
                class="plain-preview"
                tabindex="0"
              >{{
                selected?.preview
              }}</pre>
            </template>
          </section>
        </div>
        <div class="file-requirements muted">
          {{ $t('temporarySubmission.fileHint') }}
          <p v-if="typeCode === 'interactive'">
            {{ $t('temporarySubmission.interactiveHint') }}
          </p>
          <div
            v-for="item in cases"
            :key="item.name"
            class="case-summary"
          >
            <strong>{{ item.name }}</strong><span>{{
              item.input?.name || $t('temporarySubmission.missingInput')
            }}</span><span>{{
              item.answer?.name ||
                (typeCode === 'traditional'
                  ? $t('temporarySubmission.missingAnswer')
                  : '—')
            }}</span>
          </div>
        </div>
      </form>
      <NModal
        v-model:show="editOpen"
        preset="card"
        :title="$t('fork.editFile') + ' · ' + (editFile?.name || '')"
        class="temporary-file-editor"
        :style="{ width: 'min(960px, calc(100vw - 32px))' }"
        :closable="!uploading"
        :mask-closable="!uploading"
        :close-on-esc="!uploading"
      >
        <CodeEditor
          v-if="advanced"
          v-model="editText"
          :read-only="uploading"
          :language="
            editFile && isTemporaryData(editFile.name)
              ? 'plaintext'
              : editorLanguage
          "
        />
        <textarea
          v-else
          v-model="editText"
          class="file-edit-text"
          rows="16"
          :aria-label="$t('fork.editFile')"
          :disabled="uploading"
        />
        <div class="file-edit-buttons">
          <div
            v-if="uploading"
            class="import-progress"
            role="status"
            aria-live="polite"
          >
            <span>{{ uploadStatus }}</span>
            <progress
              :aria-label="$t('temporarySubmission.uploadProgress')"
              max="100"
              :value="uploadPercent !== null && uploadPercent < 100 ? uploadPercent : undefined"
            />
          </div>
          <button
            type="button"
            class="secondary"
            :disabled="uploading"
            @click="editOpen = false"
          >
            {{ $t('common.cancel') }}
          </button><button
            type="button"
            class="primary"
            :disabled="uploading"
            :aria-busy="uploading || undefined"
            @click="saveEditedFile"
          >
            {{ $t('fork.saveFile') }}
          </button>
        </div>
      </NModal>
      <NModal
        v-model:show="linkOpen"
        preset="card"
        :title="$t('temporarySubmission.fromLink')"
        class="temporary-link-dialog"
        :style="{ width: 'min(560px, calc(100vw - 32px))' }"
        :mask-closable="!uploading"
        :close-on-esc="!uploading"
        :closable="!uploading"
      >
        <form
          @submit.prevent="
            upload(
              [],
              links
                .split(/\r?\n/)
                .map((url) => url.trim())
                .filter(Boolean)
                .map((url) => ({ url })),
            )
          "
        >
          <p class="link-guide">
            {{ $t('temporarySubmission.linkGuide') }}
          </p>
          <FileImportDomainLinks class="file-host-links" />
          <label>{{ $t('temporarySubmission.linkHint')
          }}<textarea
            v-model="links"
            rows="5"
            required
            :disabled="uploading"
          />
          </label>
          <div
            v-if="uploading"
            class="import-progress"
            role="status"
            aria-live="polite"
          >
            <span>{{ uploadStatus }}</span>
            <progress
              :aria-label="$t('temporarySubmission.uploadProgress')"
              max="100"
            />
          </div>
          <button
            type="submit"
            class="primary"
            :disabled="uploading || !links.trim()"
            :aria-busy="uploading || undefined"
          >
            {{ $t('temporarySubmission.importFiles') }}
          </button>
        </form>
      </NModal>
    </div>
  </section>
</template>
<style scoped>
.fork-loading-overlay {
  position: fixed;
  inset: 0;
  z-index: 3000;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 20px;
  color: white;
  background: rgb(0 0 0 / 55%);
  backdrop-filter: blur(3px);
  cursor: wait;
}
.temporary-code-editor {
  display: block;
  width: 100%;
  min-height: 360px;
  resize: vertical;
  border: 0;
  border-radius: 0;
  background: transparent;
  color: var(--text);
  padding: 12px;
  box-sizing: border-box;
  font: 14px/1.6 var(--font-mono, monospace);
  tab-size: 4;
}
.source-error {
  color: var(--danger, #ef4444);
  padding: 0 12px;
  font-size: 13px;
}
.source-entry {
  width: 100%;
  border-bottom: 1px solid var(--border);
  margin-bottom: 6px;
}
.source-entry.active,
.source-tab.active {
  color: var(--primary);
  background: color-mix(in srgb, var(--primary) 10%, transparent);
}
.source-tab {
  padding: 4px 8px;
  font-size: 12px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--muted);
}

.temporary-submission h1 {
  margin: 8px 0;
}
.temporary-workspace {
  padding: 0;
  overflow: hidden;
}
.execution-options,
.toolbar-row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 40px;
  padding: 5px 12px;
}
.execution-options {
  flex-wrap: wrap;
  background: var(--surface-raised);
  border-bottom: 1px solid var(--border);
}
.execution-options label,
.preview-heading label {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  white-space: nowrap;
}
.execution-options input {
  width: 88px;
}
.execution-options input,
select {
  min-height: 30px;
  padding: 3px 8px;
}
.comparison-label {
  margin-left: auto;
  font-size: 13px;
}
.submission-toolbar {
  border-bottom: 1px solid var(--border);
}
.toolbar-row + .toolbar-row {
  border-top: 1px solid var(--border);
}
.toolbar-row button {
  min-height: 30px;
  padding: 4px 10px;
  font-size: 13px;
}
.submission-domain,
.private-label,
.checkbox-label {
  font-size: 13px;
}
.submission-domain {
  margin-right: auto;
}
.submit-button {
  margin-left: auto;
}
.file-workspace {
  display: grid;
  grid-template-columns: minmax(160px, 25%) minmax(0, 1fr);
  min-height: 320px;
}
.uploaded-files {
  border-right: 1px solid var(--border);
  overflow: auto;
  max-height: 510px;
  padding: 6px;
}
.pending-files {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 6px;
  color: var(--primary);
  font-size: 12px;
}
.uploaded-files h2 {
  display: flex;
  justify-content: space-between;
  font-size: 14px;
  padding: 4px 6px;
  margin: 0 0 6px;
}
.uploaded-file {
  display: flex;
  min-width: 0;
  border-radius: 3px;
}
.uploaded-file.active {
  background: color-mix(in srgb, var(--primary) 14%, transparent);
}
.file-name {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  padding: 6px;
  border: 0;
  background: none;
  color: var(--text);
  text-align: left;
  cursor: pointer;
}
.file-name span {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.file-name small {
  opacity: 0.6;
  font-size: 11px;
}
.remove-file {
  background: none;
  border: 0;
  color: var(--text);
  padding: 4px 8px;
  cursor: pointer;
}
.remove-file:hover {
  color: var(--danger, #ef4444);
}
.file-preview {
  min-width: 0;
}
.preview-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  min-height: 38px;
  padding: 4px 10px;
  border-bottom: 1px solid var(--border);
  font-size: 12px;
}
.plain-preview {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  margin: 0;
  padding: 12px;
  min-height: 280px;
}
.file-requirements {
  padding: 10px 12px;
  border-top: 1px solid var(--border);
  font-size: 12px;
}
.case-summary {
  display: flex;
  gap: 16px;
  padding-top: 4px;
}
.temporary-link-dialog textarea {
  display: block;
  width: 100%;
  margin: 8px 0 12px;
}
@media (max-width: 600px) {
  .file-workspace {
    grid-template-columns: 130px minmax(0, 1fr);
  }
  .toolbar-row {
    gap: 6px;
    padding: 6px;
  }
  .submission-domain {
    font-size: 11px;
  }
  .toolbar-row button {
    padding: 4px 6px;
  }
  .comparison-label {
    margin-left: 0;
  }
}

.file-edit-action {
  display: flex;
  justify-content: flex-end;
  padding: 4px 8px;
  border-bottom: 1px solid var(--border);
}
.file-edit-action button {
  padding: 3px 8px;
  font-size: 12px;
}
.file-edit-text {
  width: 100%;
  font-family: monospace;
  resize: vertical;
}
.file-edit-buttons {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 12px;
}
.link-guide {
  margin: 0 0 10px;
  color: var(--muted);
  line-height: 1.6;
}
.file-host-links {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 16px;
}
.file-host-links :deep(a) {
  padding: 5px 10px;
  background: var(--primary-soft);
  border-radius: 4px;
}
.import-progress {
  display: grid;
  gap: 8px;
  margin: 12px 0;
  color: var(--primary);
  font-size: 13px;
}
.import-progress progress {
  width: 100%;
  height: 8px;
  accent-color: var(--primary);
}
</style>
