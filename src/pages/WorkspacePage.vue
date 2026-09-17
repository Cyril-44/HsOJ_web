<script setup lang="ts">
import { useNotificationMessage } from '../shared/notifications/notifications'
import { useI18n } from 'vue-i18n'
import { onMounted, ref } from 'vue'
import { getApiErrorMessage } from '../shared/api/http'
import type { FileCategory } from '../features/file/types'
import { downloadFile } from '../features/file/api'
import { platformApi } from '../shared/api/platform'

const { t } = useI18n()
const workspaces = ref<unknown>(null)
const fileId = ref('')
const category = ref<FileCategory>('userdata')
const translations = ref<unknown>(null)
const locale = ref(navigator.language.startsWith('en') ? 'en-US' : 'zh-CN')
const isLoading = ref(true)
const isacting = ref(false)
const errorMessage = useNotificationMessage('error')

async function load() {
  isLoading.value = true
  errorMessage.value = ''
  try {
    workspaces.value = await platformApi.workspaces()
    translations.value = await platformApi.translations(locale.value)
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    isLoading.value = false
  }
}

async function resolveDownloadUrl() {
  if (!fileId.value.trim()) {
    errorMessage.value = t('workspace.fileIdRequired')
    return
  }
  isacting.value = true
  errorMessage.value = ''
  try {
    await downloadFile(fileId.value.trim(), fileId.value.trim(), category.value)
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    isacting.value = false
  }
}

onMounted(load)
</script>

<template>
  <section class="page">
    <div class="page-heading">
      <div>
        <p class="eyebrow">
          {{ $t('nav.workspace') }}
        </p>
        <h1>{{ $t('nav.workspace') }}</h1>
      </div>
      <div class="heading-actions">
        <RouterLink
          class="primary"
          to="/drive"
        >
          {{ $t('drive.title') }} →
        </RouterLink>
        <button
          class="secondary"
          type="button"
          @click="load"
        >
          {{ $t('common.retry') }}
        </button>
      </div>
    </div>

    <div
      v-if="isLoading"
      class="card status-card"
    >
      {{ $t('common.loading') }}
    </div>
    <template v-else>
      <div class="two-column">
        <div class="card">
          <h2>{{ $t('workspace.title') }}</h2>
          <pre class="mono raw-json">{{
            JSON.stringify(workspaces, null, 2)
          }}</pre>
        </div>
        <form
          class="card stack-form"
          @submit.prevent="resolveDownloadUrl"
        >
          <h2>{{ $t('workspace.fileDownload') }}</h2>
          <select
            v-model="category"
            :aria-label="$t('files.category')"
          >
            <option value="userdata">
              {{ $t('files.userdata') }}
            </option>
            <option value="assets">
              {{ $t('files.assets') }}
            </option>
            <option value="testdata">
              {{ $t('files.testdata') }}
            </option>
          </select>
          <label>
            {{ $t('workspace.fileId') }}
            <input
              v-model="fileId"
              required
            >
          </label>
          <button
            class="primary"
            type="submit"
            :disabled="isacting"
          >
            {{ $t('drive.download') }}
          </button>
          <p class="muted">
            {{ $t('files.downloadNote') }}
          </p>
        </form>
      </div>
      <div class="card">
        <div class="section-heading">
          <h2>{{ $t('workspace.serverTranslations') }}</h2>
          <select
            v-model="locale"
            @change="load"
          >
            <option value="zh-CN">
              zh-CN
            </option>
            <option value="en-US">
              en-US
            </option>
          </select>
        </div>
        <pre class="mono raw-json">{{
          JSON.stringify(translations, null, 2)
        }}</pre>
      </div>
    </template>
  </section>
</template>
