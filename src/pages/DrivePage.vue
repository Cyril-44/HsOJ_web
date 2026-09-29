<script setup lang="ts">
import { notify, useNotificationMessage } from '../shared/notifications/notifications'
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { binaryContent, downloadFile } from '../features/file/api'
import FileUploadField from '../features/file/FileUploadField.vue'
import { driveApi } from '../features/drive/api'
import type {
  DriveNode,
  DriveVersion,
} from '../features/drive/types'
import ReasonAction from '../shared/components/ReasonAction.vue'
import { getApiErrorMessage } from '../shared/api/http'
import { PAGE_SIZES } from '../shared/pagination'
import { usePagination } from '../shared/composables/usePagination'
import PaginationBar from '../shared/components/PaginationBar.vue'

/**
 * 个人云盘：文件列表（软删可见）、上传（UTF-8 文本，同名传新版本）、
 * 版本历史 + 一键恢复（产出新版本号）、软删（历史保留）、
 * 鉴权 Blob 下载，支持文本与二进制文件；列表客户端分页（30 个/页）。
 */
const { t } = useI18n()

const driveName = ref('')
const nodes = ref<DriveNode[]>([])
const isLoading = ref(true)
const errorMessage = useNotificationMessage('error')
const actionMessage = useNotificationMessage('success')

const showDeleted = ref(false)
const visibleNodes = computed(() =>
  showDeleted.value
    ? nodes.value
    : nodes.value.filter((node) => !node.deletedAt),
)
const { page, pageCount, paged } = usePagination(
  visibleNodes,
  PAGE_SIZES.driveFiles,
)

/* ------------------------------- 上传 ------------------------------- */

const isUploadOpen = ref(false)
const uploadName = ref('')
const uploadContent = ref('')
const isUploading = ref(false)
const uploadError = useNotificationMessage('error')
const uploadTargetId = ref('')
/** 统一上传控件的直传管线：文件走 drive 版本化上传。 */
async function driveUpload(file: File, onProgress: (percent: number) => void) {
  if (!uploadName.value.trim()) uploadName.value = file.name
  onProgress(100)
  const node = await driveApi.upload({
    name: uploadName.value.trim(),
    contentType: file.type || 'application/octet-stream',
    ...(await binaryContent(file)),
    nodeId: uploadTargetId.value || undefined,
  })
  return { id: node.fileId, contentType: file.type || 'application/octet-stream' }
}
/** 外链导入管线：url 交给服务器从文件站拉取后建节点/新版本。 */
async function driveImportUrl(url: string, file?: File) {
  const node = await driveApi.upload({
    url,
    name: uploadName.value.trim() || file?.name,
    nodeId: uploadTargetId.value || undefined,
  })
  return { id: node.id }
}

function beginUpload(target?: DriveNode) {
  isUploadOpen.value = true
  uploadError.value = ''
  uploadTargetId.value = target?.id ?? ''
  uploadName.value = target?.name ?? ''
  uploadContent.value = ''
}

/** 文本模式提交（文件模式由统一上传控件即时完成）。 */
async function upload() {
  if (!uploadName.value.trim()) {
    uploadError.value = t('drive.uploadRequired')
    return
  }
  isUploading.value = true
  uploadError.value = ''
  try {
    const node = await driveApi.upload({
      name: uploadName.value.trim(),
      contentType: 'text/plain; charset=utf-8',
      content: uploadContent.value,
      nodeId: uploadTargetId.value || undefined,
    })
    actionMessage.value = uploadTargetId.value
      ? t('drive.versionUploaded', { version: node.version })
      : t('drive.uploaded')
    isUploadOpen.value = false
    await load()
  } catch (error: unknown) {
    uploadError.value = getApiErrorMessage(error)
  } finally {
    isUploading.value = false
  }
}
function uploadedViaControl() {
  actionMessage.value = uploadTargetId.value
    ? t('drive.versionUploaded', { version: '' })
    : t('drive.uploaded')
  isUploadOpen.value = false
  void load()
}

/* ------------------------------ 下载 ------------------------------ */

async function download(node: DriveNode) {
  try {
    await downloadFile(node.fileId, node.name, 'userdata')
  } catch (error: unknown) {
    notify(getApiErrorMessage(error), 'error')
  }
}

/* --------------------------- 版本与软删 --------------------------- */

const versionsOf = ref<Record<string, DriveVersion[]>>({})

async function toggleVersions(node: DriveNode) {
  if (versionsOf.value[node.id]) {
    delete versionsOf.value[node.id]
    return
  }
  try {
    const result = await driveApi.versions(node.id)
    versionsOf.value[node.id] = result.items
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
  }
}

async function restoreVersion(node: DriveNode, versionNo: number, reason: string) {
  errorMessage.value = ''
  try {
    const updated = await driveApi.restoreVersion(node.id, versionNo, reason)
    actionMessage.value = t('drive.versionRestored', { version: updated.version })
    await load()
    await toggleVersions(node)
    await toggleVersions(node)
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
  }
}

async function removeNode(node: DriveNode, reason: string) {
  errorMessage.value = ''
  try {
    await driveApi.remove(node.id, reason)
    actionMessage.value = t('drive.deleted')
    await load()
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
  }
}

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MiB`
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KiB`
  return `${bytes} B`
}

function formatTime(iso?: string | null): string {
  return iso ? new Date(iso).toLocaleString() : '—'
}

async function load() {
  isLoading.value = true
  errorMessage.value = ''
  try {
    const [drive, nodeList] = await Promise.all([
      driveName.value ? Promise.resolve({ name: driveName.value }) : driveApi.drive(),
      driveApi.nodes(),
    ])
    driveName.value = drive.name
    nodes.value = nodeList.items
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    isLoading.value = false
  }
}

onMounted(load)
</script>

<template>
  <section class="page drive-page">
    <div class="page-heading">
      <div>
        <p class="eyebrow">
          {{ $t('nav.workspace') }}
        </p>
        <h1>{{ driveName || $t('drive.title') }}</h1>
      </div>
      <button
        class="primary"
        type="button"
        @click="beginUpload()"
      >
        + {{ $t('drive.upload') }}
      </button>
    </div>

    <!-- 上传 / 新版本 -->
    <form
      v-if="isUploadOpen"
      class="card drive-upload-form"
      @submit.prevent="upload"
    >
      <h2>
        {{
          uploadTargetId
            ? $t('drive.uploadNewVersion')
            : $t('drive.upload')
        }}
      </h2>
      <label v-if="!uploadTargetId">
        {{ $t('drive.fileName') }}
        <input
          v-model="uploadName"
          maxlength="255"
          required
        >
      </label>
      <FileUploadField
        :upload="driveUpload"
        :import-via-url="driveImportUrl"
        :button-label="$t('files.chooseFile')"
        @uploaded="uploadedViaControl"
      />
      <label>
        {{ $t('drive.content') }}
        <textarea
          v-model="uploadContent"
          rows="8"
          class="mono"
        />
      </label>

      <div class="button-row">
        <button
          class="primary"
          type="submit"
          :disabled="isUploading"
        >
          {{ $t('common.submit') }}
        </button>
        <button
          class="secondary"
          type="button"
          @click="isUploadOpen = false"
        >
          {{ $t('common.cancel') }}
        </button>
      </div>
    </form>

    <div
      v-if="isLoading"
      class="card status-card"
    >
      {{ $t('common.loading') }}
    </div>

    <template v-else>
      <label class="checkbox-label card drive-deleted-toggle">
        <input
          v-model="showDeleted"
          type="checkbox"
        >
        {{ $t('drive.showDeleted') }}
      </label>

      <div class="card data-table">
        <div class="data-row data-head drive-grid">
          <span>{{ $t('drive.fileName') }}</span>
          <span>{{ $t('drive.version') }}</span>
          <span>{{ $t('drive.size') }}</span>
          <span>{{ $t('submission.finishedAt') }}</span>
          <span>{{ $t('common.actions') }}</span>
        </div>
        <template
          v-for="node in paged"
          :key="node.id"
        >
          <div class="data-row drive-grid">
            <span :class="{ 'drive-name--deleted': node.deletedAt }">
              {{ node.name }}
              <span
                v-if="node.deletedAt"
                class="muted"
              >（{{ $t('drive.deletedTag') }}）</span>
            </span>
            <span>v{{ node.version }}</span>
            <span>{{ formatSize(node.size) }}</span>
            <span>{{ formatTime(node.updatedAt) }}</span>
            <span class="drive-actions">
              <button
                class="secondary-action"
                type="button"
                @click="download(node)"
              >
                {{ $t('drive.download') }}
              </button>
              <button
                v-if="!node.deletedAt"
                class="secondary-action"
                type="button"
                @click="beginUpload(node)"
              >
                {{ $t('drive.newVersion') }}
              </button>
              <button
                class="secondary-action"
                type="button"
                @click="toggleVersions(node)"
              >
                {{ $t('drive.versions') }}
              </button>
              <ReasonAction
                v-if="!node.deletedAt"
                :action-label="$t('common.delete')"
                :auto-reason="$t('drive.reasons.delete')"
                button-class="secondary"
                @run="(reason) => removeNode(node, reason)"
              />
            </span>
          </div>

          <!-- 版本历史 + 恢复 -->
          <div
            v-if="versionsOf[node.id]"
            class="drive-versions"
          >
            <div
              v-for="version in versionsOf[node.id]"
              :key="version.versionNo"
              class="drive-version-row"
            >
              <span class="mono">v{{ version.versionNo }}</span>
              <span class="muted">{{ formatSize(version.size) }}</span>
              <span class="muted">{{ formatTime(version.createdAt) }}</span>
              <button
                type="button"
                class="small-button"
                @click="download({ ...node, fileId: version.fileId })"
              >
                {{ $t('drive.download') }}
              </button>
              <ReasonAction
                v-if="version.versionNo !== node.version"
                :action-label="$t('common.restore')"
                :auto-reason="$t('drive.reasons.restore')"
                button-class="secondary"
                @run="(reason) => restoreVersion(node, version.versionNo, reason)"
              />
              <span
                v-else
                class="muted"
              >{{ $t('drive.currentVersion') }}</span>
            </div>
          </div>
        </template>
      </div>

      <PaginationBar
        v-model:page="page"
        :pages="pageCount"
        :total="visibleNodes.length"
      />
    </template>
  </section>
</template>

<style scoped>
.drive-page {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.drive-upload-form {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.drive-upload-form label {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 14px;
}

.drive-deleted-toggle {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  align-self: flex-start;
  font-size: 13px;
  padding: 8px 14px;
}

.drive-grid {
  grid-template-columns: 1fr 64px 90px 170px minmax(300px, auto);
}

.drive-name--deleted {
  opacity: 0.55;
}

.drive-actions {
  display: inline-flex;
  gap: 6px;
  align-items: center;
  flex-wrap: wrap;
}

.drive-download-error {
  margin-left: 16px;
}

.drive-versions {
  padding: 8px 16px 12px;
  border-top: 1px dashed color-mix(in srgb, currentColor 15%, transparent);
}

.drive-version-row {
  display: grid;
  grid-template-columns: 56px 80px 170px auto 1fr;
  gap: 12px;
  align-items: center;
  padding: 4px 0;
  font-size: 13px;
}
</style>
