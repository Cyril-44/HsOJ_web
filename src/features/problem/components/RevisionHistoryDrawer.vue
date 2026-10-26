<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { problemApi } from '../api'
import type { ProblemEditorSnapshot, ProblemRevision } from '../types'
import { selectContent, availableContents } from '../statement'
import {
  testdataWorkspaceApi,
  type TestdataHistoryEntry,
} from '../testdata-workspace'
import TestdataScoreSummary from './TestdataScoreSummary.vue'
import StatementRenderer from './StatementRenderer.vue'
import ReasonAction from '../../../shared/components/ReasonAction.vue'
import { useAuthStore } from '../../auth/stores/auth'
import { useLocale } from '../../../shared/i18n/useLocale'
import { useUserNames } from '../../../shared/user-names/useUserNames'
import { getApiErrorMessage } from '../../../shared/api/http'

/**
 * 编辑页右侧历史抽屉：修订列表（可恢复）+ 只读预览。
 * 预览分三栏——题面（StatementRenderer）、配置（修订元信息）、
 * 数据（按测试数据历史版本预览分数；测试数据有独立的历史版本，
 * 在测试数据页的“恢复历史”里管理）。
 */
const props = defineProps<{
  open: boolean
  problem: ProblemEditorSnapshot | null
  slug: string
  /** 恢复中的修订 id（禁用按钮用）。 */
  restoringId?: string
}>()
const emit = defineEmits<{
  close: []
  restore: [revision: ProblemRevision, reason: string]
}>()
const { t } = useI18n()
const { locale } = useLocale()
const auth = useAuthStore()

const revisions = ref<ProblemRevision[]>([])
const historyLoading = ref(false)
const historyError = ref('')
const selected = ref<ProblemRevision | null>(null)
const previewTab = ref<'statement' | 'config' | 'testdata'>('statement')
const previewBranch = ref('')
let historyRequest = 0
async function loadHistory() {
  const request = ++historyRequest
  historyLoading.value = true
  historyError.value = ''
  try {
    const result = await problemApi.revisions(props.slug)
    if (request !== historyRequest) return
    revisions.value = result.items
    selected.value =
      result.items.find((item) => item.id === selected.value?.id) ??
      result.items[0] ??
      null
  } catch (error) {
    if (request === historyRequest)
      historyError.value = getApiErrorMessage(error)
  } finally {
    if (request === historyRequest) historyLoading.value = false
  }
}
watch(
  [() => props.open, () => props.slug, () => props.problem?.currentRevisionId],
  ([open]) => {
    if (open) void loadHistory()
    else {
      historyRequest++
      selected.value = null
      revisions.value = []
    }
  },
)
watch(selected, () => {
  previewTab.value = 'statement'
  syncPreviewBranch()
})
function syncPreviewBranch() {
  const available = availableContents(selected.value?.branches ?? []).map(
    (item) => item.branch,
  )
  if (!available.includes(previewBranch.value))
    previewBranch.value = available[0] ?? ''
}
watch(() => selected.value?.branches, syncPreviewBranch)

const content = computed(() =>
  selected.value
    ? selectContent(selected.value.branches, previewBranch.value)
    : null,
)

function restoreReason(revision: ProblemRevision) {
  return t('problemEditor.reasons.restore', {
    revisionNo: revision.revisionNo,
  })
}

/* ── 数据（测试数据）只读摘要 ── */
const snapshots = ref<TestdataHistoryEntry[]>([])
const selectedVersion = ref(0)
const snapshot = computed(() =>
  snapshots.value.find((entry) => entry.version === selectedVersion.value),
)
const snapshotError = ref('')
const snapshotLoading = ref(false)
let snapshotRequest = 0
watch(
  [() => props.open, () => props.slug],
  async ([open, slug]) => {
    const request = ++snapshotRequest
    snapshots.value = []
    if (!open || !slug) return
    snapshotLoading.value = true
    snapshotError.value = ''
    try {
      const result = await testdataWorkspaceApi.history(slug)
      if (request !== snapshotRequest) return
      snapshots.value = result.items
      selectedVersion.value = result.items[0]?.version ?? 0
    } catch (error) {
      if (request === snapshotRequest)
        snapshotError.value = getApiErrorMessage(error)
    } finally {
      if (request === snapshotRequest) snapshotLoading.value = false
    }
  },
  { immediate: true },
)

/* ── 操作者显示名 ── */
const { resolve: resolveUserName } = useUserNames()
function actorLabel(id: string | undefined) {
  if (!id) return '—'
  if (id === auth.user?.id) return t('common.currentUser')
  return resolveUserName(id) ?? `${id.slice(0, 8)}…`
}

function formatDateTime(value: string | null) {
  return value
    ? new Intl.DateTimeFormat(locale.value, {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(new Date(value))
    : '—'
}

function formatMemoryKb(kb: number) {
  return kb >= 1024 ? `${Math.round(kb / 1024)} MiB` : `${kb} KiB`
}

/* 左缘拉伸条：向左拖动加宽抽屉（最小 420px，最大 94vw）。 */
const drawerWidth = ref(Math.min(520, Math.round(window.innerWidth * 0.94)))
let resizeSession: { startX: number; startWidth: number } | null = null
function startResize(event: PointerEvent) {
  event.preventDefault()
  resizeSession = { startX: event.clientX, startWidth: drawerWidth.value }
  const onMove = (move: PointerEvent) => {
    if (!resizeSession) return
    const max = Math.round(window.innerWidth * 0.94)
    const next =
      resizeSession.startWidth + (resizeSession.startX - move.clientX)
    drawerWidth.value = Math.min(max, Math.max(420, next))
  }
  const onUp = () => {
    resizeSession = null
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
  }
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp)
}
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="history-drawer-backdrop" @click="emit('close')" />
    <div
      v-if="open"
      class="history-resizer"
      :style="{ right: `${drawerWidth}px` }"
      @pointerdown="startResize"
    />
    <aside
      v-if="open"
      class="history-drawer"
      :style="{ width: `${drawerWidth}px` }"
      :aria-label="$t('problemEditor.revisionHistory')"
    >
      <header class="history-drawer-head">
        <h2>{{ $t('problemEditor.revisionHistory') }}</h2>
        <button type="button" class="secondary" @click="emit('close')">
          {{ $t('common.cancel') }}
        </button>
      </header>

      <div class="history-drawer-body">
        <!-- 修订列表 -->
        <div class="history-list">
          <p v-if="historyLoading" role="status">{{ $t('common.loading') }}</p>
          <div v-else-if="historyError" role="alert">
            {{ historyError }}
            <button type="button" @click="loadHistory">
              {{ $t('common.retry') }}
            </button>
          </div>
          <button
            v-for="revision in revisions"
            :key="revision.id"
            type="button"
            class="history-item"
            :class="{ 'history-item--active': selected?.id === revision.id }"
            @click="selected = revision"
          >
            <span class="mono history-item-no">#{{ revision.revisionNo }}</span>
            <span class="history-item-meta">
              <span :class="`history-state history-state--${revision.state}`">
                {{ revision.state }}
              </span>
              {{ formatDateTime(revision.createdAt) }}
            </span>
            <span class="muted history-item-reason">
              {{ revision.reason || '—' }}
            </span>
          </button>
          <p v-if="revisions.length === 0" class="muted">
            {{ $t('common.empty') }}
          </p>
        </div>

        <!-- 只读预览 -->
        <div v-if="selected" class="history-preview">
          <div class="tabs history-preview-tabs">
            <button
              type="button"
              :class="{ active: previewTab === 'statement' }"
              @click="previewTab = 'statement'"
            >
              {{ $t('problemEditor.editorTabs.statement') }}
            </button>
            <button
              type="button"
              :class="{ active: previewTab === 'config' }"
              @click="previewTab = 'config'"
            >
              {{ $t('problemEditor.editorTabs.config') }}
            </button>
            <button
              type="button"
              :class="{ active: previewTab === 'testdata' }"
              @click="previewTab = 'testdata'"
            >
              {{ $t('problemEditor.editorTabs.testdata') }}
            </button>
          </div>

          <!-- 题面 -->
          <template v-if="previewTab === 'statement'">
            <select
              v-if="availableContents(selected.branches).length > 1"
              v-model="previewBranch"
              class="history-locale-select"
              :aria-label="$t('problem.branch')"
            >
              <option
                v-for="item in availableContents(selected.branches)"
                :key="item.branch"
                :value="item.branch"
              >
                {{ item.branch }}
              </option>
            </select>
            <h3 class="history-title">
              {{ content?.title }}
            </h3>
            <StatementRenderer
              v-if="content"
              :key="selected.id + content.branch"
              :content="content"
            />
            <p v-else class="muted">
              {{ $t('problem.noStatement') }}
            </p>
          </template>

          <!-- 配置 -->
          <dl v-else-if="previewTab === 'config'" class="history-config">
            <div>
              <dt>{{ $t('problemEditor.state') }}</dt>
              <dd>{{ selected.state }}</dd>
            </div>
            <div>
              <dt>{{ $t('problemEditor.visibility') }}</dt>
              <dd>{{ selected.visibility }}</dd>
            </div>
            <div>
              <dt>{{ $t('problemEditor.fields.type') }}</dt>
              <dd>{{ selected.typeCode }}</dd>
            </div>
            <div>
              <dt>{{ $t('problemEditor.fields.timeLimit') }}</dt>
              <dd>{{ selected.timeLimitMs }} ms</dd>
            </div>
            <div>
              <dt>{{ $t('problemEditor.fields.memoryLimit') }}</dt>
              <dd>{{ formatMemoryKb(selected.memoryLimitKb) }}</dd>
            </div>
            <div>
              <dt>{{ $t('problemEditor.changedBy') }}</dt>
              <dd>{{ actorLabel(selected.createdBy) }}</dd>
            </div>
            <div>
              <dt>{{ $t('problemEditor.reason') }}</dt>
              <dd>{{ selected.reason || '—' }}</dd>
            </div>
            <div>
              <dt>{{ $t('problemEditor.createdAt') }}</dt>
              <dd>{{ formatDateTime(selected.createdAt) }}</dd>
            </div>
            <div>
              <dt>{{ $t('problemEditor.publishedAt') }}</dt>
              <dd>{{ formatDateTime(selected.publishedAt) }}</dd>
            </div>
          </dl>

          <!-- 数据（测试数据只读摘要） -->
          <div v-else class="history-testdata">
            <p class="muted history-testdata-note">
              {{ $t('problemEditor.history.testdataNote') }}
            </p>
            <p v-if="snapshotLoading">
              {{ $t('common.loading') }}
            </p>
            <p v-else-if="snapshotError" role="alert">
              {{ snapshotError }}
            </p>
            <template v-else-if="snapshots.length">
              <label>
                {{ $t('problemEditor.history.testdataVersion') }}
                <select
                  v-model="selectedVersion"
                  class="history-testdata-version"
                >
                  <option
                    v-for="entry in snapshots"
                    :key="entry.version"
                    :value="entry.version"
                  >
                    #{{ entry.version }} ·
                    {{ formatDateTime(entry.updatedAt) }} · {{ entry.reason }}
                  </option>
                </select>
              </label>
              <TestdataScoreSummary v-if="snapshot" :groups="snapshot.groups" />
            </template>
            <p v-else>{{ $t('common.empty') }}</p>
          </div>

          <!-- 恢复 -->
          <div
            v-if="problem && selected.id !== problem.currentRevisionId"
            class="history-restore"
          >
            <ReasonAction
              :action-label="$t('common.restore')"
              :auto-reason="restoreReason(selected)"
              button-class="secondary"
              :disabled="restoringId === selected.id"
              @run="
                (reason: string) =>
                  selected && emit('restore', selected, reason)
              "
            />
          </div>
        </div>
      </div>
    </aside>
  </Teleport>
</template>

<style scoped>
.history-resizer {
  position: fixed;
  top: 0;
  bottom: 0;
  z-index: 152;
  width: 10px;
  margin-right: -5px;
  cursor: col-resize;
  touch-action: none;
}
.history-resizer:hover,
.history-resizer:active {
  background: color-mix(in srgb, var(--primary, #2563eb) 30%, transparent);
}
.history-drawer-backdrop {
  position: fixed;
  inset: 0;
  z-index: 150;
  background: rgb(0 0 0 / 35%);
}
.history-drawer {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  z-index: 151;
  width: min(520px, 94vw);
  max-width: 94vw;
  display: flex;
  flex-direction: column;
  background: var(--surface, #fff);
  border-left: 1px solid var(--border);
  box-shadow: -12px 0 34px rgb(0 0 0 / 12%);
}
.history-drawer-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 16px;
  border-bottom: 1px solid var(--border);
}
.history-drawer-head h2 {
  margin: 0;
  font-size: 1.05rem;
}
.history-drawer-body {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: 200px 1fr;
}
.history-list {
  overflow-y: auto;
  border-right: 1px solid var(--border);
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.history-item {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 8px 10px;
  border: 1px solid transparent;
  border-radius: 8px;
  background: none;
  text-align: left;
  cursor: pointer;
  font: inherit;
  color: inherit;
}
.history-item:hover {
  background: var(--surface-muted, #8881);
}
.history-item--active {
  border-color: var(--primary);
  background: color-mix(in srgb, var(--primary) 8%, transparent);
}
.history-item-no {
  font-weight: 700;
}
.history-item-meta {
  font-size: 12px;
  display: flex;
  gap: 8px;
  align-items: center;
}
.history-item-reason {
  font-size: 12px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.history-state {
  padding: 1px 8px;
  border-radius: 999px;
  font-size: 11px;
  background: color-mix(in srgb, currentColor 8%, transparent);
}
.history-state--active {
  color: #2f9e6e;
}
.history-state--draft {
  color: #b8860b;
}
.history-preview {
  overflow-y: auto;
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.history-preview-tabs {
  display: flex;
  gap: 4px;
}
.history-preview-tabs button {
  padding: 6px 14px;
  border-radius: 8px;
  border: none;
  background: none;
  cursor: pointer;
  font: inherit;
  color: inherit;
}
.history-preview-tabs button.active {
  background: var(--primary);
  color: white;
}
.history-locale-select {
  width: auto;
}
.history-title {
  margin: 0;
}
.history-config {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 8px 16px;
  margin: 0;
}
.history-config dt {
  font-size: 12px;
  opacity: 0.65;
}
.history-config dd {
  margin: 0;
  font-weight: 600;
  overflow-wrap: anywhere;
}
.history-testdata-note {
  font-size: 12px;
}
.history-td-group {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 10px;
  border: 1px solid var(--border);
  border-radius: 8px;
}
.history-restore {
  margin-top: auto;
  padding-top: 12px;
  border-top: 1px dashed var(--border);
}
@media (max-width: 720px) {
  .history-drawer-body {
    grid-template-columns: 1fr;
    grid-template-rows: auto 1fr;
  }
  .history-list {
    max-height: 30vh;
    border-right: none;
    border-bottom: 1px solid var(--border);
  }
}
</style>
