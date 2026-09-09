<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { getApiErrorMessage } from '../shared/api/http'
import { platformApi } from '../shared/api/platform'

const workspaces = ref<unknown>(null)
const fileId = ref('')
const downloadUrl = ref('')
const translations = ref<unknown>(null)
const locale = ref(navigator.language.startsWith('en') ? 'en-US' : 'zh-CN')
const isLoading = ref(true)
const isacting = ref(false)
const errorMessage = ref('')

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
    errorMessage.value = '请输入文件 ID'
    return
  }
  isacting.value = true
  errorMessage.value = ''
  try {
    const result = await platformApi.downloadUrl(fileId.value.trim())
    downloadUrl.value = result.url ?? ''
    if (!downloadUrl.value) errorMessage.value = 'API 未返回下载 URL'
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
          Workspace
        </p>
        <h1>{{ $t('nav.workspace') }}</h1>
      </div>
      <button
        class="secondary"
        type="button"
        @click="load"
      >
        {{ $t('common.retry') }}
      </button>
    </div>
    <p
      v-if="errorMessage"
      class="error-message card"
    >
      {{ errorMessage }}
    </p>
    <div
      v-if="isLoading"
      class="card status-card"
    >
      {{ $t('common.loading') }}
    </div>
    <template v-else>
      <div class="two-column">
        <div class="card">
          <h2>工作区</h2>
          <pre class="mono raw-json">{{
            JSON.stringify(workspaces, null, 2)
          }}</pre>
        </div>
        <form
          class="card stack-form"
          @submit.prevent="resolveDownloadUrl"
        >
          <h2>文件下载</h2>
          <label>
            文件 ID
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
            获取预签名 URL
          </button>
          <a
            v-if="downloadUrl"
            class="primary link-button"
            :href="downloadUrl"
            target="_blank"
            rel="noreferrer"
          >下载文件</a>
          <p class="muted">
            前端只消费后端返回的短时 URL，不保存对象存储密钥。
          </p>
        </form>
      </div>
      <div class="card">
        <div class="section-heading">
          <h2>服务端翻译</h2>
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
