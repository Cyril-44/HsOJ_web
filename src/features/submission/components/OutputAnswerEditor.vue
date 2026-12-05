<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { importAnswerFiles, type AnswerDraft } from '../answer-files'
import { fileApi } from '../../file/api'
import FileUploadField, {
  type UnifiedUploadRequest,
} from '../../file/FileUploadField.vue'
import { uploadAccountKey, uploadQueue } from '../../file/upload-jobs'
import {
  createUploadId,
  toUploadJobProgress,
} from '../../file/upload-stream'
import { useAuthStore } from '../../auth/stores/auth'
import { getApiErrorMessage } from '../../../shared/api/http'
import { notify } from '../../../shared/notifications/notifications'
import CodeEditor from '../../../shared/components/CodeEditor.vue'

const model = defineModel<AnswerDraft[]>({ required: true })
const props = defineProps<{
  names: string[]
  disabled?: boolean
  advanced?: boolean
  compactToolbar?: boolean
}>()
const emit = defineEmits<{ busy: [value: boolean] }>()
const { t } = useI18n()
const auth = useAuthStore()
let generation = 0
onBeforeUnmount(() => {
  generation++
  emit('busy', false)
})
const active = ref('')
const uploading = ref(false)
const error = ref('')
const selected = computed(() =>
  model.value.find((file) => file.name === active.value),
)
watch(
  () => props.names,
  (names) => {
    generation++
    uploading.value = false
    emit('busy', false)
    error.value = ''
    model.value = names.map((name) => ({ name, text: '', present: false }))
    active.value = names[0] ?? ''
  },
  { immediate: true },
)

function fallbackNameFromUrl(url: string) {
  try {
    const base = new URL(url).pathname.split('/').filter(Boolean).pop()
    if (base) return base
  } catch {
    /* ignore */
  }
  return 'answers.zip'
}

function enqueueUpload(request: UnifiedUploadRequest): boolean {
  if (props.disabled || uploading.value) return false
  if (!uploadQueue.canEnqueue()) {
    notify(t('uploadQueue.capacity'), 'error')
    return false
  }
  const uploadId = createUploadId()
  const current = generation
  const label =
    request.kind === 'link'
      ? `${t('outputAnswers.title')} · ${request.urls[0]}`
      : `${t('outputAnswers.title')} · ${request.files
          .slice(0, 3)
          .map((file) => file.name)
          .join(', ')}${request.files.length > 3 ? ` +${request.files.length - 3}` : ''}`
  return uploadQueue.enqueue({
    id: uploadId,
    label,
    ...(request.kind === 'files'
      ? { fileNames: request.files.map((file) => file.name) }
      : {}),
    account: uploadAccountKey(auth.user?.id),
    run: async (progress, signal) => {
      uploading.value = true
      emit('busy', true)
      error.value = ''
      try {
        let candidateFiles: File[]
        if (request.kind === 'files') {
          candidateFiles = request.files
          progress({
            phase: 'saving',
            fileIndex: 1,
            fileCount: candidateFiles.length,
          })
        } else {
          candidateFiles = []
          for (const url of request.urls) {
            const stored = await fileApi.importUserFileQueued(
              { url },
              (event) => progress(toUploadJobProgress(event)),
              signal,
            )
            const blob = await fileApi.blob(stored.id, 'userdata', { signal })
            candidateFiles.push(
              new File([blob], stored.name || fallbackNameFromUrl(url), {
                type: stored.contentType || blob.type,
              }),
            )
          }
        }
        const next = await importAnswerFiles(candidateFiles, model.value)
        if (current === generation) model.value = next
        progress({
          phase: 'committing',
          fileIndex: 1,
          fileCount: candidateFiles.length,
        })
      } catch (cause) {
        const message =
          cause instanceof Error && cause.message.startsWith('outputAnswers.')
            ? t(cause.message)
            : getApiErrorMessage(cause)
        if (current === generation) error.value = message
        throw new Error(message)
      } finally {
        if (current === generation) {
          uploading.value = false
          emit('busy', false)
        }
      }
    },
  })
}
function replace() {
  if (!selected.value) return
  selected.value.file = undefined
  selected.value.preview = undefined
  selected.value.text = ''
  selected.value.present = true
}
function writeAnswer(value: string) {
  if (
    !selected.value ||
    selected.value.file ||
    props.disabled ||
    uploading.value
  )
    return
  selected.value.text = value
  selected.value.present = true
}
defineExpose({ enqueueUpload })
</script>

<template>
  <section
    class="answer-editor"
    :aria-label="t('outputAnswers.title')"
  >
    <div
      v-show="!compactToolbar"
      class="answer-toolbar"
    >
      <h2>{{ t('outputAnswers.title') }}</h2>
      <FileUploadField
        upload-menu
        target="local"
        multiple
        :disabled="disabled || uploading"
        :button-label="t('outputAnswers.uploadFiles')"
        :enqueue-upload="enqueueUpload"
      />
    </div>
    <p class="muted">
      {{ t('outputAnswers.hint') }}
    </p>
    <p
      v-if="error"
      role="alert"
    >
      {{ error }}
    </p>
    <p
      v-if="!names.length"
      role="status"
    >
      {{ t('outputAnswers.noFiles') }}
    </p>
    <div
      class="answer-tabs"
      role="tablist"
      :aria-label="t('outputAnswers.title')"
    >
      <button
        v-for="file in model"
        :key="file.name"
        type="button"
        role="tab"
        :aria-selected="active === file.name"
        :class="{ active: active === file.name }"
        @click="active = file.name"
      >
        {{ file.name }} <span
          v-if="file.present"
          aria-hidden="true"
        >✓</span>
      </button>
    </div>
    <div
      v-if="selected"
      role="tabpanel"
    >
      <div class="answer-status">
        <span>{{ selected.name
        }}<template v-if="selected.file">
          · {{ selected.file.size }} B</template></span>
        <button
          type="button"
          class="text-button"
          :disabled="disabled || uploading"
          @click="replace"
        >
          {{
            t(selected.file ? 'outputAnswers.replace' : 'outputAnswers.empty')
          }}
        </button>
      </div>
      <p
        v-if="selected.file && selected.file.size > 1024"
        class="muted"
      >
        {{ t('outputAnswers.previewHint') }}
      </p>
      <CodeEditor
        v-if="advanced"
        :model-value="
          selected.file ? (selected.preview ?? '') : (selected.text ?? '')
        "
        :label="selected.name"
        language="plaintext"
        :read-only="!!selected.file || disabled || uploading"
        @update:model-value="writeAnswer"
      />
      <textarea
        v-else-if="selected.file"
        :value="selected.preview"
        :aria-label="selected.name"
        readonly
        spellcheck="false"
      />
      <textarea
        v-else
        v-model="selected.text"
        :aria-label="selected.name"
        :disabled="disabled || uploading"
        spellcheck="false"
        @input="selected.present = true"
      />
    </div>
  </section>
</template>

<style scoped>
.answer-toolbar,
.answer-status {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
}
.answer-toolbar h2 {
  flex: 1;
  margin: 0;
}
.answer-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 0;
  border-bottom: 1px solid var(--border);
}
.answer-tabs button {
  border: 0;
  border-radius: 0;
  background: transparent;
  padding: 10px 16px;
}
.answer-tabs button.active {
  color: var(--primary);
  box-shadow: inset 0 -2px var(--primary);
}
.answer-status {
  justify-content: space-between;
  margin: 14px 0;
}
textarea {
  width: 100%;
  min-height: 320px;
  resize: vertical;
  font-family: monospace;
  line-height: 1.6;
  box-sizing: border-box;
}
</style>
