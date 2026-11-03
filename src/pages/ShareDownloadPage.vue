<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { getApiErrorMessage } from '../shared/api/http'
import { driveApi } from '../features/drive/api'
import type { PublicDriveShare } from '../features/drive/types'

const route = useRoute()
const token = computed(() => String(route.params.token ?? ''))
const share = ref<PublicDriveShare | null>(null)
const loading = ref(true)
const downloading = ref(false)
const password = ref('')
const errorMessage = ref('')
const ready = ref(false)
let generation = 0
let downloadGeneration = 0
let downloadController: AbortController | null = null

function cancelDownload() {
  downloadGeneration += 1
  downloadController?.abort()
  downloadController = null
  downloading.value = false
}

async function loadShare() {
  const run = ++generation
  loading.value = true
  errorMessage.value = ''
  share.value = null
  password.value = ''
  try {
    const result = await driveApi.publicShare(token.value)
    if (run !== generation) return
    share.value = result
    ready.value = true
  } catch (cause) {
    if (run === generation) errorMessage.value = getApiErrorMessage(cause)
  } finally {
    if (run === generation) loading.value = false
  }
}

function attachmentFilename(value: string): string | undefined {
  const utf8 = value.match(/filename\*=UTF-8''([^;]+)/i)?.[1]
  if (utf8) {
    try {
      return decodeURIComponent(utf8.replace(/^"|"$/g, ''))
    } catch {
      return utf8
    }
  }
  return value.match(/filename="?([^";]+)"?/i)?.[1]
}

async function download() {
  if (!share.value || downloading.value) return
  const run = ++downloadGeneration
  const shareToken = token.value
  const controller = new AbortController()
  downloadController = controller
  downloading.value = true
  errorMessage.value = ''
  try {
    const result = await driveApi.publicShareDownload(
      shareToken,
      password.value || undefined,
      controller.signal,
    )
    if (run !== downloadGeneration || shareToken !== token.value) return
    const url = URL.createObjectURL(result.blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download =
      attachmentFilename(result.contentDisposition) ||
      share.value.name ||
      'shared-files.zip'
    document.body.append(anchor)
    anchor.click()
    anchor.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    password.value = ''
  } catch (cause) {
    if (
      run === downloadGeneration &&
      controller.signal.reason?.name !== 'AbortError'
    )
      errorMessage.value = getApiErrorMessage(cause)
  } finally {
    if (run === downloadGeneration) {
      downloading.value = false
      downloadController = null
    }
  }
}

watch(token, () => {
  cancelDownload()
  void loadShare()
})
onMounted(() => void loadShare())
onBeforeUnmount(() => {
  generation += 1
  cancelDownload()
})
</script>

<template>
  <main class="page share-download-page">
    <section class="card share-download-card">
      <p class="eyebrow">{{ $t('fileShare.eyebrow') }}</p>
      <h1>{{ $t('fileShare.title') }}</h1>
      <p v-if="loading" class="muted" role="status">
        {{ $t('common.loading') }}
      </p>
      <template v-else-if="share">
        <p v-if="share.name" class="share-name">{{ share.name }}</p>
        <p class="muted">
          {{
            share.fileCount !== undefined
              ? $t('fileShare.fileCount', { count: share.fileCount })
              : $t('fileShare.contentsReady')
          }}
        </p>
        <p v-if="share.expiresAt" class="muted">
          {{
            $t('fileShare.expiresAt', {
              date: new Date(share.expiresAt).toLocaleString(),
            })
          }}
        </p>
        <form class="share-download-form" @submit.prevent="download">
          <label v-if="share.passwordRequired">
            {{ $t('fileShare.password') }}
            <input
              v-model="password"
              type="password"
              autocomplete="current-password"
              required
            />
          </label>
          <button
            class="primary"
            type="submit"
            :disabled="downloading || (share.passwordRequired && !password)"
          >
            {{ downloading ? $t('common.loading') : $t('fileShare.download') }}
          </button>
        </form>
      </template>
      <p v-if="errorMessage" class="share-download-error" role="alert">
        {{ errorMessage }}
      </p>
      <p v-if="!loading && !share && !errorMessage && ready" class="muted">
        {{ $t('fileShare.unavailable') }}
      </p>
    </section>
  </main>
</template>

<style scoped>
.share-download-page {
  display: grid;
  min-height: 70vh;
  place-items: center;
}
.share-download-card {
  width: min(520px, 100%);
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.share-download-card h1,
.share-download-card p {
  margin-block: 0;
}
.share-name {
  overflow-wrap: anywhere;
  font-size: 1.1rem;
  font-weight: 600;
}
.share-download-form,
.share-download-form label {
  display: flex;
  flex-direction: column;
  gap: 9px;
}
.share-download-form {
  margin-top: 8px;
}
.share-download-error {
  color: var(--danger, #c92a2a);
}
</style>
