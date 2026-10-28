<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { NModal } from 'naive-ui'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { fileApi } from '../features/file/api'
import { problemApi } from '../features/problem/api'
import { submissionApi } from '../features/submission/api'
import {
  pairTemporaryFiles,
  temporaryFilesReady,
  isTemporaryData,
  isTemporarySource,
  mergeTemporaryFiles,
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
const error = useNotificationMessage('error')
const languages = ref<LanguageCatalogEntry[]>([]),
  language = ref('')
const typeCode = ref<'traditional' | 'interactive'>('traditional')
const files = ref<TemporaryUploadedFile[]>([]),
  sourceFileId = ref(''),
  selectedId = ref('')
const pendingFiles = ref<File[]>([])
const initializing = ref(false),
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
const advanced = ref(
  localStorage.getItem('oj.submission.disableAdvancedEditor') !== 'true',
)
watch(advanced, (enabled) =>
  localStorage.setItem('oj.submission.disableAdvancedEditor', String(!enabled)),
)
const sourceFiles = computed(() =>
  files.value.filter((item) => isTemporarySource(item.name)),
)
const selected = computed(() =>
  files.value.find((item) => item.fileId === selectedId.value),
)
const sourceFile = computed(() =>
  sourceFiles.value.find((item) => item.fileId === sourceFileId.value),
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
    Boolean(sourceFile.value?.size) &&
    sourceFile.value!.size <= 1048576 &&
    temporaryFilesReady(cases.value, typeCode.value === 'interactive') &&
    (typeCode.value === 'interactive'
      ? hasInteractor.value
      : !hasInteractor.value) &&
    sourceFiles.value.length === 1,
)
const editorLanguage = computed(() =>
  selected.value?.name.endsWith('.cpp') ? 'cpp' : language.value.split('/')[0],
)
async function loadLanguages() {
  loading.value = true
  try {
    languages.value = (await problemApi.languageCatalog()).items
    if (!language.value)
      language.value = languages.value.some(
        (item) => item.language === 'cpp' && item.version === '17',
      )
        ? 'cpp/17'
        : languages.value[0]
          ? [languages.value[0].language, languages.value[0].version]
              .filter(Boolean)
              .join('/')
          : ''
  } catch (cause) {
    error.value = getApiErrorMessage(cause)
  } finally {
    loading.value = false
  }
}
async function upload(localFiles: File[] = [], urls: { url: string }[] = []) {
  if (uploading.value || busy.value || initializing.value) return false
  const generation = forkGeneration
  uploading.value = true
  try {
    const result = await submissionApi.uploadTemporaryFiles(localFiles, urls)
    if (generation !== forkGeneration) return false
    const next = mergeTemporaryFiles(files.value, result.items)
    // A completed batch changes local state atomically; failures preserve it.
    files.value = next
    if (!next.some((item) => item.fileId === sourceFileId.value))
      sourceFileId.value = sourceFiles.value[0]?.fileId ?? ''
    selectedId.value =
      result.items.find((item) => isTemporarySource(item.name))?.fileId ??
      result.items[0]?.fileId ??
      ''
    if (localFiles.length) pendingFiles.value = []
    linkOpen.value = false
    links.value = ''
    return true
  } catch (cause) {
    if (generation !== forkGeneration) return false
    error.value =
      cause instanceof Error && cause.message.startsWith('temporarySubmission.')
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
  if (sourceFileId.value === id)
    sourceFileId.value = sourceFiles.value[0]?.fileId ?? ''
  if (selectedId.value === id)
    selectedId.value = sourceFileId.value || files.value[0]?.fileId || ''
}
async function submit() {
  if (!ready.value) return
  busy.value = true
  try {
    const metadata = {
      typeCode: typeCode.value,
      language: language.value,
      sourceFileId: sourceFileId.value,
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
    sourceFileId.value = ''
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
  sourceFileId.value = ''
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
  <section class="page temporary-submission">
    <RouterLink class="back-link" to="/submissions"
      >← {{ $t('nav.submissions') }}</RouterLink
    >
    <h1>{{ $t('temporarySubmission.title') }}</h1>
    <p class="muted">{{ $t('temporarySubmission.description') }}</p>
    <p v-if="forkId" class="muted" role="status">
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
    <form class="temporary-workspace card" @submit.prevent="submit">
      <div class="execution-options">
        <label
          >{{ $t('temporarySubmission.format')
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
          </select></label
        >
        <label
          >{{ $t('problem.timeLimit') }} (ms)<input
            v-model.number="timeLimitMs"
            type="number"
            min="100"
            required
            :disabled="busy || initializing"
        /></label>
        <label
          >{{ $t('problem.memoryLimit') }} (MiB)<input
            v-model.number="memoryMiB"
            type="number"
            min="1"
            max="8192"
            required
            :disabled="busy || initializing"
        /></label>
        <span class="comparison-label"
          >{{ $t('temporarySubmission.checker') }}：{{
            special
              ? $t('judgeConfig.special')
              : typeCode === 'interactive'
                ? $t('temporarySubmission.interactorJudges')
                : $t('judgeConfig.default')
          }}</span
        >
      </div>
      <div class="submission-toolbar">
        <div class="toolbar-row">
          <LanguagePicker
            v-model="language"
            :problem="{ languages }"
            :disabled="busy || loading || initializing"
            @change="language = $event"
          />
          <span class="submission-domain"
            >{{ $t('problemSubmit.submissionDomain') }}：{{
              $t('temporarySubmission.personal')
            }}</span
          >
          <button
            type="button"
            class="secondary"
            :disabled="busy || uploading || initializing"
            @click="fileInput?.click()"
          >
            {{
              uploading
                ? $t('common.loading')
                : $t('temporarySubmission.chooseFiles')
            }}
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
          />
        </div>
        <div class="toolbar-row">
          <span class="private-label">{{
            $t('temporarySubmission.private')
          }}</span>
          <label class="checkbox-label"
            ><input v-model="advanced" type="checkbox" />{{
              $t('temporarySubmission.loadEditor')
            }}</label
          >
          <button
            type="submit"
            class="primary submit-button"
            :disabled="!ready"
          >
            {{ busy ? $t('common.loading') : $t('temporarySubmission.run') }}
          </button>
        </div>
      </div>
      <div class="file-workspace">
        <aside class="uploaded-files">
          <h2>
            {{ $t('temporarySubmission.testFiles') }}
            <span>{{ cases.length }}</span>
          </h2>
          <p v-if="!files.length" class="muted">
            {{ $t('temporarySubmission.fileHint') }}
          </p>
          <div
            v-if="pendingFiles.length"
            class="pending-files"
            aria-live="polite"
          >
            <small>{{
              uploading
                ? $t('common.loading')
                : $t('temporarySubmission.pendingFiles')
            }}</small>
            <span v-for="file in pendingFiles" :key="file.name">{{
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
              <span>{{ item.name }}</span
              ><small>{{ item.size.toLocaleString() }} B</small>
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
            <label
              >{{ $t('temporarySubmission.sourceFile')
              }}<select
                v-model="sourceFileId"
                :disabled="busy || initializing"
                @change="selectedId = sourceFileId"
              >
                <option
                  v-for="item in sourceFiles"
                  :key="item.fileId"
                  :value="item.fileId"
                >
                  {{ item.name }}
                </option>
              </select></label
            >
            <span>{{ selected?.name || $t('problem.submitCode') }}</span>
            <span v-if="selected?.truncated" class="muted">{{
              $t('temporarySubmission.truncated')
            }}</span>
          </div>
          <div v-if="forkId && selected" class="file-edit-action">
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
              @click="editSelected"
            >
              {{ editBusy ? $t('common.loading') : $t('fork.editFile') }}
            </button>
          </div>
          <CodeEditor
            v-if="advanced && selected"
            :key="selected.fileId"
            :model-value="selected.preview"
            :language="editorLanguage"
            read-only
            :label="$t('temporarySubmission.preview')"
          />
          <pre v-else class="plain-preview" tabindex="0">{{
            selected?.preview
          }}</pre>
        </section>
      </div>
      <div class="file-requirements muted">
        {{ $t('temporarySubmission.fileHint') }}
        <p v-if="typeCode === 'interactive'">
          {{ $t('temporarySubmission.interactiveHint') }}
        </p>
        <p v-if="sourceFiles.length > 1">
          {{ $t('temporarySubmission.oneSource') }}
        </p>
        <div v-for="item in cases" :key="item.name" class="case-summary">
          <strong>{{ item.name }}</strong
          ><span>{{
            item.input?.name || $t('temporarySubmission.missingInput')
          }}</span
          ><span>{{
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
        <button
          type="button"
          class="secondary"
          :disabled="uploading"
          @click="editOpen = false"
        >
          {{ $t('common.cancel') }}</button
        ><button
          type="button"
          class="primary"
          :disabled="uploading"
          @click="saveEditedFile"
        >
          {{ uploading ? $t('common.loading') : $t('fork.saveFile') }}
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
        <label
          >{{ $t('temporarySubmission.linkHint')
          }}<textarea v-model="links" rows="5" required :disabled="uploading" />
        </label>
        <button
          type="submit"
          class="primary"
          :disabled="uploading || !links.trim()"
        >
          {{
            uploading
              ? $t('common.loading')
              : $t('temporarySubmission.importFiles')
          }}
        </button>
      </form>
    </NModal>
  </section>
</template>
<style scoped>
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
</style>
