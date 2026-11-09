<script setup lang="ts">
import { onScopeDispose, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { getApiErrorMessage } from '../../shared/api/http'
import { fileApi } from './api'
import { selectPersonalBackground } from './personal-background'
import { resourceGeneration } from '../../shared/files/resources'

const props = defineProps<{ userId?: string }>()
const { t } = useI18n()
const fileInput = ref<HTMLInputElement | null>(null)
const busy = ref(false)
const error = ref('')
const MAX_BYTES = 10 * 1024 * 1024
let active = true
onScopeDispose(() => {
  active = false
})

const extensionMimeTypes: Record<string, string> = {
  avif: 'image/avif',
  bmp: 'image/bmp',
  gif: 'image/gif',
  heic: 'image/heic',
  heif: 'image/heif',
  ico: 'image/x-icon',
  jxl: 'image/jxl',
  png: 'image/png',
  svg: 'image/svg+xml',
  webp: 'image/webp',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
}

async function isDecodableImage(file: File) {
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    return image.naturalWidth > 0 && image.naturalHeight > 0
  } catch {
    return false
  } finally {
    URL.revokeObjectURL(url)
  }
}

async function chooseFile() {
  error.value = ''
  const file = fileInput.value?.files?.[0]
  const userId = props.userId
  if (!file || !userId) return
  const generation = resourceGeneration.value
  const originalMime = file.type.trim().toLowerCase()
  const ext = file.name.split('.').pop()?.toLowerCase() ?? ''
  const fallbackMime =
    ext !== file.name.toLowerCase() ? (extensionMimeTypes[ext] ?? '') : ''
  const mediaType = originalMime || fallbackMime
  if (originalMime && !originalMime.startsWith('image/')) {
    error.value = t('backgroundImage.invalidType')
    if (fileInput.value) fileInput.value.value = ''
    return
  }
  if (file.size > MAX_BYTES) {
    error.value = t('backgroundImage.tooLarge')
    if (fileInput.value) fileInput.value.value = ''
    return
  }
  if (!mediaType.startsWith('image/')) {
    error.value = t('backgroundImage.invalidType')
    if (fileInput.value) fileInput.value.value = ''
    return
  }
  busy.value = true
  try {
    if (!(await isDecodableImage(file))) {
      if (active && generation === resourceGeneration.value)
        error.value = t('backgroundImage.invalidImage')
      return
    }
    if (
      !active ||
      props.userId !== userId ||
      generation !== resourceGeneration.value
    )
      return
    const result = await fileApi.uploadMultipart({
      category: 'assets',
      file,
      contentType: mediaType,
    })
    if (!result?.id)
      throw new Error('The uploaded background file was not returned.')
    if (
      active &&
      props.userId === userId &&
      generation === resourceGeneration.value
    )
      selectPersonalBackground(userId, result.id, file)
  } catch (cause) {
    if (active && generation === resourceGeneration.value)
      error.value = getApiErrorMessage(cause, t('backgroundImage.uploadFailed'))
  } finally {
    busy.value = false
    if (fileInput.value) fileInput.value.value = ''
  }
}

function removeBackground() {
  error.value = ''
  if (props.userId) selectPersonalBackground(props.userId, null)
}
</script>

<template>
  <section class="background-preference" :aria-busy="busy">
    <div class="background-copy">
      <strong>{{ t('backgroundImage.title') }}</strong>
      <span>{{ t('backgroundImage.hint') }}</span>
    </div>
    <div class="background-actions">
      <button
        type="button"
        :disabled="busy || !userId"
        @click="fileInput?.click()"
      >
        {{ busy ? t('backgroundImage.loading') : t('backgroundImage.choose') }}
      </button>
      <button
        type="button"
        :disabled="busy || !userId"
        @click="removeBackground"
      >
        {{ t('backgroundImage.remove') }}
      </button>
      <input
        ref="fileInput"
        class="visually-hidden"
        type="file"
        accept="image/*"
        @change="chooseFile"
      />
    </div>
    <p v-if="error" class="background-error" role="alert">{{ error }}</p>
  </section>
</template>

<style scoped>
.background-preference {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  flex-wrap: wrap;
}
.background-copy {
  display: grid;
  gap: 0.25rem;
}
.background-copy span {
  color: var(--muted, #64748b);
  font-size: 0.875rem;
}
.background-actions {
  display: flex;
  gap: 0.5rem;
}
.background-actions button {
  border: 1px solid var(--border, #d8e0eb);
  border-radius: 4px;
  background: var(--surface, #fff);
  padding: 0.4rem 0.7rem;
  cursor: pointer;
}
.background-actions button:disabled {
  opacity: 0.6;
  cursor: wait;
}
.background-error {
  flex-basis: 100%;
  margin: 0;
  color: #b42318;
}
.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}
</style>
