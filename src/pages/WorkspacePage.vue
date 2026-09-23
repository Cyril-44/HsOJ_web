<script setup lang="ts">
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import DrivePage from './DrivePage.vue'
import type { FileCategory } from '../features/file/types'
import { downloadFile } from '../features/file/api'
import { getApiErrorMessage } from '../shared/api/http'
import { notify } from '../shared/notifications/notifications'

/**
 * 个人空间：两个选项卡——云盘（与个人主页的云盘页签共用同一组件）
 * 与文件下载（按文件 UUID + 类别安全下载）。
 */
const { t } = useI18n()
const tab = ref<'drive' | 'download'>('drive')

const fileId = ref('')
const category = ref<FileCategory>('userdata')
const isDownloading = ref(false)

async function resolveDownload() {
  if (!fileId.value.trim() || isDownloading.value) return
  isDownloading.value = true
  try {
    await downloadFile(fileId.value.trim(), fileId.value.trim(), category.value)
    notify(t('workspace.downloaded'), 'success')
  } catch (error: unknown) {
    notify(getApiErrorMessage(error), 'error')
  } finally {
    isDownloading.value = false
  }
}
</script>

<template>
  <section class="page workspace-page">
    <div class="page-heading">
      <div>
        <p class="eyebrow">
          {{ $t('nav.workspace') }}
        </p>
        <h1>{{ $t('workspace.title') }}</h1>
      </div>
    </div>

    <div
      class="tabs workspace-tabs"
      role="tablist"
      :aria-label="$t('nav.workspace')"
    >
      <button
        type="button"
        role="tab"
        :aria-selected="tab === 'drive'"
        :class="{ active: tab === 'drive' }"
        @click="tab = 'drive'"
      >
        {{ $t('drive.title') }}
      </button>
      <button
        type="button"
        role="tab"
        :aria-selected="tab === 'download'"
        :class="{ active: tab === 'download' }"
        @click="tab = 'download'"
      >
        {{ $t('workspace.fileDownload') }}
      </button>
    </div>

    <DrivePage v-if="tab === 'drive'" />

    <form
      v-else
      class="card stack-form workspace-download"
      @submit.prevent="resolveDownload"
    >
      <h2>{{ $t('workspace.fileDownload') }}</h2>
      <label>
        {{ $t('files.category') }}
        <select v-model="category">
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
      </label>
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
        :disabled="isDownloading"
      >
        {{ isDownloading ? $t('common.loading') : $t('drive.download') }}
      </button>
      <p class="muted">
        {{ $t('files.downloadNote') }}
      </p>
    </form>
  </section>
</template>

<style scoped>
.workspace-page {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.workspace-tabs {
  margin: 0;
}
.workspace-download {
  max-width: 560px;
}
.workspace-download h2 {
  margin: 0 0 6px;
}
</style>
