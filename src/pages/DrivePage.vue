<script setup lang="ts">
import {
  notify,
  useNotificationMessage,
} from '../shared/notifications/notifications'
import { computed, onMounted, ref, watch } from 'vue'
import ConfirmDialog from '../shared/components/ConfirmDialog.vue'
import { selectNodes, type TreeNode } from '../features/problem/file-tree'
import { useI18n } from 'vue-i18n'
import { downloadFile, isValidImportUrl } from '../features/file/api'
import { driveApi } from '../features/drive/api'
import type { DriveNode, DriveVersion } from '../features/drive/types'
import ReasonAction from '../shared/components/ReasonAction.vue'
import { getApiErrorMessage } from '../shared/api/http'
import { useServerPagination } from '../shared/composables/useServerPagination'
import PaginationBar from '../shared/components/PaginationBar.vue'

/** 个人云盘：服务端分页和已删除筛选；保留文件版本与批量操作。 */
const { t } = useI18n()

const driveName = ref('')
const errorMessage = useNotificationMessage('error')
const actionMessage = useNotificationMessage('success')
const showDeleted = ref(false)
const {
  items: nodes,
  isLoading,
  page,
  pageCount,
  total,
  go,
  load: loadPage,
} = useServerPagination<DriveNode>({
  kind: 'driveFiles',
  fetchPage: (page, pageSize) =>
    driveApi
      .nodes({ page, pageSize, showDeleted: showDeleted.value })
      .then((result) => { errorMessage.value = ''; return result }).catch((cause) => {
        errorMessage.value = getApiErrorMessage(cause)
        throw cause
      }),
})

/* ------------------------------- 上传 ------------------------------- */

const isUploadOpen = ref(false)
const uploadName = ref('')
const uploadContent = ref('')
type UploadMode = 'file' | 'link' | 'text'
const uploadMode = ref<UploadMode>('file')
const uploadModes: UploadMode[] = ['file', 'link', 'text']
const uploadFile = ref<File | null>(null)
const uploadUrl = ref('')
const uploadProgress = ref(0)
const isUploading = ref(false)
const uploadError = useNotificationMessage('error')
const uploadTargetId = ref('')
function beginUpload(target?: DriveNode) {
  isUploadOpen.value = true
  uploadError.value = ''
  uploadTargetId.value = target?.id ?? ''
  uploadName.value = target?.name ?? ''
  uploadContent.value = ''
  uploadMode.value = 'file'
  uploadFile.value = null
  uploadUrl.value = ''
  uploadProgress.value = 0
}

function pickFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (file) {
    if (
      !uploadTargetId.value &&
      (!uploadName.value || uploadName.value === uploadFile.value?.name)
    )
      uploadName.value = file.name
    uploadFile.value = file
  }
  input.value = ''
}

/** 三种模式共用一个提交动作，成功后刷新一次。 */
async function upload() {
  if (isUploading.value) return
  if (uploadMode.value === 'text' && !uploadName.value.trim()) {
    uploadError.value = t('drive.uploadRequired')
    return
  }
  if (uploadMode.value === 'file' && !uploadFile.value) return
  if (
    uploadMode.value === 'link' &&
    !isValidImportUrl(uploadUrl.value.trim())
  ) {
    uploadError.value = t('fileImport.invalidUrl')
    return
  }
  isUploading.value = true
  uploadError.value = ''
  uploadProgress.value = 0
  try {
    const target = {
      name: uploadName.value.trim(),
      nodeId: uploadTargetId.value || undefined,
    }
    const node =
      uploadMode.value === 'file'
        ? await driveApi.uploadMultipart(
            { ...target, file: uploadFile.value! },
            (percent) => {
              uploadProgress.value = percent
            },
          )
        : await driveApi.upload(
            uploadMode.value === 'link'
              ? { ...target, url: uploadUrl.value.trim() }
              : {
                  ...target,
                  contentType: 'text/plain; charset=utf-8',
                  content: uploadContent.value,
                },
          )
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

async function restoreVersion(
  node: DriveNode,
  versionNo: number,
  reason: string,
) {
  errorMessage.value = ''
  try {
    const updated = await driveApi.restoreVersion(node.id, versionNo, reason)
    actionMessage.value = t('drive.versionRestored', {
      version: updated.version,
    })
    await load()
    await toggleVersions(node)
    await toggleVersions(node)
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
  }
}

const selectedNodeIds = ref(new Set<string>())
const selectionAnchor = ref<string | null>(null)
const deleting = ref(false)
const deleteDialog = ref<InstanceType<typeof ConfirmDialog>>()
const pendingDelete = ref<{ ids: string[]; reason: string } | null>(null)
const selectableNodes = computed(() =>
  nodes.value.filter((node) => !node.deletedAt),
)
const allPageSelected = computed(
  () =>
    selectableNodes.value.length > 0 &&
    selectableNodes.value.every((node) => selectedNodeIds.value.has(node.id)),
)
function selectionNode(node: DriveNode): TreeNode {
  return {
    name: node.name,
    path: node.id,
    file: { id: node.id, path: node.id, size: node.size },
    children: new Map(),
  }
}
function selectNode(node: DriveNode, event: MouseEvent | KeyboardEvent) {
  if (node.deletedAt || deleting.value) return
  const result = selectNodes(
    selectedNodeIds.value,
    selectionAnchor.value,
    selectionNode(node),
    selectableNodes.value.map(selectionNode),
    event,
  )
  selectedNodeIds.value = result.selected
  selectionAnchor.value = result.anchor
}
function selectPage() {
  if (deleting.value) return
  const next = new Set(selectedNodeIds.value)
  for (const node of selectableNodes.value) {
    if (allPageSelected.value) next.delete(node.id)
    else next.add(node.id)
  }
  selectedNodeIds.value = next
  selectionAnchor.value = null
}
function requestDelete(ids: string[], reason = t('drive.reasons.delete')) {
  if (deleting.value || ids.length === 0) return
  if (ids.length > 10000) {
    notify(t('problemFiles.deleteTooMany'), 'error')
    return
  }
  pendingDelete.value = { ids: [...new Set(ids)], reason }
  deleteDialog.value?.show()
}
async function confirmDelete() {
  const pending = pendingDelete.value
  pendingDelete.value = null
  if (!pending || deleting.value) return
  deleting.value = true
  errorMessage.value = ''
  try {
    const result = await driveApi.removeMany(pending.ids, pending.reason)
    const removed = new Set(result.nodeIds)
    selectedNodeIds.value = new Set(
      [...selectedNodeIds.value].filter((id) => !removed.has(id)),
    )
    selectionAnchor.value = null
    actionMessage.value = t('problemFiles.deleted', { count: result.count })
    await loadPage(page.value)
  } catch (error) {
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    deleting.value = false
  }
}
watch(showDeleted, () => void loadPage(1))
watch([page, showDeleted], () => {
  selectionAnchor.value = null
})
watch(nodes, () => {
  const activeIds = new Set(
    nodes.value.filter((node) => !node.deletedAt).map((node) => node.id),
  )
  selectedNodeIds.value = new Set(
    [...selectedNodeIds.value].filter((id) => activeIds.has(id)),
  )
})

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MiB`
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KiB`
  return `${bytes} B`
}

function formatTime(iso?: string | null): string {
  return iso ? new Date(iso).toLocaleString() : '—'
}

async function load() {
  errorMessage.value = ''
  if (!driveName.value)
    void driveApi
      .drive()
      .then((drive) => {
        driveName.value = drive.name
      })
      .then((result) => { errorMessage.value = ''; return result }).catch((cause) => {
        errorMessage.value = getApiErrorMessage(cause)
      })
  await loadPage(page.value)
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
        {{ uploadTargetId ? $t('drive.uploadNewVersion') : $t('drive.upload') }}
      </h2>
      <div
        class="drive-upload-modes"
        role="tablist"
        :aria-label="$t('drive.uploadMode')"
      >
        <button
          v-for="mode in uploadModes"
          :id="`drive-upload-tab-${mode}`"
          :key="mode"
          type="button"
          role="tab"
          :aria-selected="uploadMode === mode"
          aria-controls="drive-upload-panel"
          :disabled="isUploading"
          @click="uploadMode = mode"
        >
          {{ $t(`drive.modes.${mode}`) }}
        </button>
      </div>
      <label v-if="!uploadTargetId">
        {{ $t('drive.fileName') }}
        <input
          v-model="uploadName"
          maxlength="255"
          :required="uploadMode === 'text'"
          :disabled="isUploading"
        >
      </label>

      <div
        id="drive-upload-panel"
        role="tabpanel"
        :aria-labelledby="`drive-upload-tab-${uploadMode}`"
      >
        <template v-if="uploadMode === 'file'">
          <input
            type="file"
            :aria-label="$t('drive.modes.file')"
            :disabled="isUploading"
            @change="pickFile"
          >
          <ul
            v-if="uploadFile"
            class="drive-pending-files"
            :aria-label="$t('fileImport.pendingFiles')"
          >
            <li>
              <span>{{ uploadFile.name }}</span>
              <span class="muted">{{ formatSize(uploadFile.size) }}</span>
              <button
                type="button"
                class="secondary-action"
                :aria-label="
                  $t('fileImport.removeFile', { name: uploadFile.name })
                "
                :disabled="isUploading"
                @click="uploadFile = null"
              >
                ×
              </button>
            </li>
          </ul>
          <progress
            v-if="isUploading"
            :value="uploadProgress"
            max="100"
            :aria-label="$t('drive.upload')"
          />
        </template>
        <label v-else-if="uploadMode === 'link'">
          {{ $t('drive.modes.link') }}
          <input
            v-model="uploadUrl"
            type="url"
            :placeholder="$t('fileImport.placeholder')"
            :disabled="isUploading"
            required
          >
        </label>
        <label v-else>
          {{ $t('drive.content') }}
          <textarea
            v-model="uploadContent"
            rows="8"
            class="mono"
            :disabled="isUploading"
          />
        </label>
      </div>

      <div class="button-row">
        <button
          class="primary"
          type="submit"
          :disabled="isUploading || (uploadMode === 'file' && !uploadFile)"
        >
          {{ $t('common.submit') }}
        </button>
        <button
          class="secondary"
          type="button"
          :disabled="isUploading"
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

      <div class="drive-batch-actions">
        <label class="checkbox-label">
          <input
            type="checkbox"
            :checked="allPageSelected"
            :disabled="deleting || selectableNodes.length === 0"
            @change="selectPage"
          >
          {{ $t('drive.selectPage') }}
        </label>
        <button
          type="button"
          class="danger"
          :disabled="deleting || selectedNodeIds.size === 0"
          @click="requestDelete([...selectedNodeIds])"
        >
          {{
            deleting
              ? $t('common.loading')
              : $t('problemFiles.deleteSelected', {
                count: selectedNodeIds.size,
              })
          }}
        </button>
      </div>
      <div class="card data-table">
        <div class="data-row data-head drive-grid">
          <span>{{ $t('drive.fileName') }}</span>
          <span>{{ $t('drive.version') }}</span>
          <span>{{ $t('drive.size') }}</span>
          <span>{{ $t('submission.finishedAt') }}</span>
          <span>{{ $t('common.actions') }}</span>
        </div>
        <template
          v-for="node in nodes"
          :key="node.id"
        >
          <div
            class="data-row drive-grid"
            :class="{ 'drive-row--selected': selectedNodeIds.has(node.id) }"
          >
            <span
              class="drive-name"
              :class="{ 'drive-name--deleted': node.deletedAt }"
              @click="selectNode(node, $event)"
            >
              <input
                v-if="!node.deletedAt"
                type="checkbox"
                :aria-label="$t('drive.selectFile', { name: node.name })"
                :checked="selectedNodeIds.has(node.id)"
                :disabled="deleting"
                @click.stop="selectNode(node, $event)"
                @keydown.space.prevent="selectNode(node, $event)"
              >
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
                :disabled="deleting"
                @run="(reason) => requestDelete([node.id], reason)"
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
                @run="
                  (reason) => restoreVersion(node, version.versionNo, reason)
                "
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
        :page="page"
        :pages="pageCount"
        :total="total"
        @update:page="go"
      />
    </template>
    <ConfirmDialog
      ref="deleteDialog"
      :title="$t('common.delete')"
      :message="
        $t('problemFiles.confirmDelete', {
          count: pendingDelete?.ids.length ?? 0,
        })
      "
      :confirm-label="$t('common.delete')"
      danger
      @confirm="confirmDelete"
      @cancel="pendingDelete = null"
    />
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

.drive-upload-modes {
  display: flex;
  flex-wrap: wrap;
  border-bottom: 1px solid var(--border);
}
.drive-upload-modes button {
  flex: 1;
  padding: 10px 14px;
  border: 0;
  border-bottom: 2px solid transparent;
  border-radius: 0;
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
}
.drive-upload-modes button[aria-selected='true'] {
  border-bottom-color: var(--primary);
  color: var(--primary);
  background: var(--primary-soft);
}
.drive-upload-modes button:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: -2px;
}
.drive-upload-modes button:disabled {
  cursor: wait;
}
.drive-pending-files {
  list-style: none;
  padding: 0;
  margin: 10px 0 0;
}
.drive-pending-files li {
  display: flex;
  align-items: center;
  gap: 10px;
  overflow-wrap: anywhere;
}
.drive-pending-files li > :first-child {
  flex: 1;
  min-width: 0;
}
.drive-upload-form progress {
  width: 100%;
  margin-top: 10px;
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

.drive-batch-actions,
.drive-name {
  display: flex;
  align-items: center;
  gap: 10px;
}
.drive-batch-actions {
  justify-content: space-between;
}
.drive-row--selected {
  background: var(--primary-soft);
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
