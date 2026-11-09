<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { fileApi } from './api'
import { uploadedAvatarId } from './avatar-source'
import { resourceGeneration } from '../../shared/files/resources'

const props = defineProps<{
  modelValue: string
  disabled?: boolean
  inputLabel?: string
}>()
const emit = defineEmits<{
  (event: 'update:modelValue', value: string): void
  (event: 'uploading', value: boolean): void
}>()
const { t } = useI18n()
const mode = ref<'url' | 'upload'>(
  uploadedAvatarId(props.modelValue) ? 'upload' : 'url',
)
const urlDraft = ref(uploadedAvatarId(props.modelValue) ? '' : props.modelValue)
const uploadDraft = ref(
  uploadedAvatarId(props.modelValue) ? props.modelValue : '',
)
const progress = ref(0)
const busy = ref(false)
const error = ref('')
const fileInput = ref<HTMLInputElement | null>(null)
const MAX_BYTES = 10 * 1024 * 1024
const disabled = computed(() => props.disabled || busy.value)
let mounted = true
let uploadSequence = 0
let lastEmittedValue = props.modelValue

watch(
  () => props.modelValue,
  (value) => {
    if (uploadedAvatarId(value)) mode.value = 'upload'
    else {
      if (value !== lastEmittedValue) uploadDraft.value = ''
      urlDraft.value = value
      mode.value = 'url'
    }
    lastEmittedValue = value
  },
)

function setMode(next: 'url' | 'upload') {
  mode.value = next
  error.value = ''
  if (next === 'url' && uploadDraft.value) updateValue(urlDraft.value)
  else if (next === 'upload' && uploadDraft.value)
    updateValue(uploadDraft.value)
}

async function isDecodableImage(file: File) {
  const objectUrl = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = objectUrl
    await image.decode()
    return image.naturalWidth > 0 && image.naturalHeight > 0
  } catch {
    return false
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}

async function chooseFile() {
  const file = fileInput.value?.files?.[0]
  if (!file) return
  error.value = ''
  if (!file.type.toLowerCase().startsWith('image/') || file.size > MAX_BYTES) {
    error.value = t('profileImage.invalidFile')
    if (fileInput.value) fileInput.value.value = ''
    return
  }
  busy.value = true
  const sequence = ++uploadSequence
  const generation = resourceGeneration.value
  emit('uploading', true)
  progress.value = 0
  try {
    if (!(await isDecodableImage(file)))
      throw new Error(t('profileImage.invalidImage'))
    if (
      !mounted ||
      sequence !== uploadSequence ||
      generation !== resourceGeneration.value
    )
      return
    const result = await fileApi.uploadMultipart(
      {
        category: 'assets',
        file,
        contentType: file.type,
      },
      (percent) => {
        if (mounted && sequence === uploadSequence) progress.value = percent
      },
    )
    if (
      !mounted ||
      sequence !== uploadSequence ||
      generation !== resourceGeneration.value
    )
      return
    if (!result?.id) throw new Error(t('profileImage.uploadFailed'))
    uploadDraft.value = `/files/${result.id}/raw`
    updateValue(uploadDraft.value)
  } catch (cause) {
    error.value =
      cause instanceof Error ? cause.message : t('profileImage.uploadFailed')
  } finally {
    if (!mounted || sequence !== uploadSequence) return
    busy.value = false
    emit('uploading', false)
    if (fileInput.value) fileInput.value.value = ''
  }
}

function updateUrl(value: string) {
  urlDraft.value = value
  updateValue(value)
}

function updateValue(value: string) {
  lastEmittedValue = value
  emit('update:modelValue', value)
}

function clear() {
  urlDraft.value = ''
  uploadDraft.value = ''
  updateValue('')
}

onBeforeUnmount(() => {
  mounted = false
  uploadSequence++
  if (busy.value) emit('uploading', false)
})
</script>

<template>
  <div class="avatar-source-field" :aria-busy="busy">
    <div
      class="avatar-source-modes"
      role="group"
      :aria-label="t('profileImage.source')"
    >
      <button
        type="button"
        :disabled="disabled"
        :aria-pressed="mode === 'url'"
        @click="setMode('url')"
      >
        {{ t('profileImage.urlMode') }}
      </button>
      <button
        type="button"
        :disabled="disabled"
        :aria-pressed="mode === 'upload'"
        @click="setMode('upload')"
      >
        {{ t('profileImage.uploadMode') }}
      </button>
      <button type="button" :disabled="disabled || !modelValue" @click="clear">
        {{ t('profileImage.clear') }}
      </button>
    </div>
    <input
      v-if="mode === 'url'"
      :value="urlDraft"
      type="url"
      :aria-label="inputLabel"
      maxlength="2048"
      placeholder="https://…"
      :disabled="disabled"
      @input="updateUrl(($event.target as HTMLInputElement).value)"
    />
    <div v-else class="avatar-source-upload">
      <button type="button" :disabled="disabled" @click="fileInput?.click()">
        {{ busy ? t('profileImage.uploading') : t('profileImage.choose') }}
      </button>
      <span v-if="uploadedAvatarId(modelValue)" class="muted">{{
        t('profileImage.uploaded')
      }}</span>
      <input
        ref="fileInput"
        class="avatar-source-file"
        type="file"
        accept="image/*"
        :disabled="disabled"
        @change="chooseFile"
      />
    </div>
    <progress
      v-if="busy"
      :value="progress"
      max="100"
      :aria-label="t('profileImage.progress')"
    />
    <p v-if="error" class="avatar-source-error" role="alert">{{ error }}</p>
  </div>
</template>

<style scoped>
.avatar-source-field {
  display: grid;
  gap: 0.4rem;
}
.avatar-source-modes,
.avatar-source-upload {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.5rem;
}
.avatar-source-modes button[aria-pressed='true'] {
  border-color: var(--primary, #4c6ef5);
  color: var(--primary, #4c6ef5);
}
.avatar-source-file {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
}
.avatar-source-field progress {
  width: 100%;
}
.avatar-source-error {
  margin: 0;
  color: #b42318;
}
</style>
