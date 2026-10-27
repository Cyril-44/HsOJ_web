<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { importAnswerFiles, type AnswerDraft } from '../answer-files'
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
let generation = 0
onBeforeUnmount(() => {
  generation++
  emit('busy', false)
})
const active = ref('')
const uploading = ref(false)
const error = ref('')
const input = ref<HTMLInputElement>()
const zipInput = ref<HTMLInputElement>()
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

async function importFiles(event: Event) {
  const target = event.target as HTMLInputElement
  const files = Array.from(target.files ?? [])
  target.value = ''
  if (!files.length || uploading.value) return
  uploading.value = true
  emit('busy', true)
  error.value = ''
  const current = generation
  try {
    const next = await importAnswerFiles(files, model.value)
    if (current === generation) model.value = next
  } catch (cause) {
    if (current === generation)
      error.value = t(
        cause instanceof Error ? cause.message : 'outputAnswers.invalidZip',
      )
  } finally {
    if (current === generation) {
      uploading.value = false
      emit('busy', false)
    }
  }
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
defineExpose({
  chooseFiles: () => {
    if (!props.disabled && !uploading.value) input.value?.click()
  },
  chooseZip: () => {
    if (!props.disabled && !uploading.value) zipInput.value?.click()
  },
})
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
      <button
        type="button"
        class="secondary"
        :disabled="disabled || uploading"
        @click="input?.click()"
      >
        {{ t('outputAnswers.importFiles') }}
      </button>
      <button
        type="button"
        class="secondary"
        :disabled="disabled || uploading"
        @click="zipInput?.click()"
      >
        {{ t('outputAnswers.importZip') }}
      </button>
      <input
        ref="input"
        type="file"
        multiple
        hidden
        :disabled="disabled || uploading"
        @change="importFiles"
      >
      <input
        ref="zipInput"
        type="file"
        accept=".zip"
        hidden
        :disabled="disabled || uploading"
        @change="importFiles"
      >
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
