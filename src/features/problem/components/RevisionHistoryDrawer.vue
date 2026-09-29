<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type {
  ProblemDetail,
  ProblemRevision,
} from '../types'
import { selectContent, availableContents } from '../statement'
import { testdataWorkspaceApi } from '../testdata-workspace'
import StatementRenderer from './StatementRenderer.vue'
import ReasonAction from '../../../shared/components/ReasonAction.vue'
import { useAuthStore } from '../../auth/stores/auth'
import { useLocale } from '../../../shared/i18n/useLocale'
import { useUserNames } from '../../../shared/user-names/useUserNames'
import { getApiErrorMessage } from '../../../shared/api/http'

/**
 * 编辑页右侧历史抽屉：修订列表（可恢复）+ 只读预览。
 * 预览分三栏——题面（StatementRenderer）、配置（修订元信息）、
 * 数据（当前测试数据快照的结构摘要；测试数据有独立的历史版本，
 * 在测试数据页的“恢复历史”里管理）。
 */
const props = defineProps<{
  open: boolean
  problem: ProblemDetail | null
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

const revisions = computed(() =>
  [...(props.problem?.revisions ?? [])].sort(
    (a, b) => b.revisionNo - a.revisionNo,
  ),
)
const selected = ref<ProblemRevision | null>(null)
const previewTab = ref<'statement' | 'config' | 'testdata'>('statement')
const previewLocale = ref(locale.value)

watch(
  () => props.open,
  (open) => {
    if (open && !selected.value) selected.value = revisions.value[0] ?? null
  },
)
watch(selected, () => {
  previewTab.value = 'statement'
  syncPreviewLocale()
})
function syncPreviewLocale() {
  const available = availableContents(selected.value?.locales ?? []).map(
    (item) => item.locale,
  )
  if (!available.includes(previewLocale.value))
    previewLocale.value =
      selectContent(selected.value?.locales ?? [], locale.value)?.locale ?? ''
}
watch(
  () => selected.value?.locales,
  syncPreviewLocale,
)

const content = computed(() =>
  selected.value
    ? selectContent(selected.value.locales, previewLocale.value)
    : null,
)

function restoreReason(revision: ProblemRevision) {
  return t('problemEditor.reasons.restore', {
    revisionNo: revision.revisionNo,
  })
}

/* ── 数据（测试数据）只读摘要 ── */
type Snapshot = Awaited<ReturnType<typeof testdataWorkspaceApi.read>>
const snapshot = ref<Snapshot | null>(null)
const snapshotError = ref('')
const snapshotLoading = ref(false)
watch(
  [() => props.open, previewTab],
  ([open, tab]) => {
    if (open && tab === 'testdata' && !snapshot.value && !snapshotLoading.value && props.slug) {
      snapshotLoading.value = true
      snapshotError.value = ''
      testdataWorkspaceApi
        .read(props.slug)
        .then((result) => (snapshot.value = result))
        .catch((error) => (snapshotError.value = getApiErrorMessage(error)))
        .finally(() => (snapshotLoading.value = false))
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

/** 当前测试数据快照的总用例数。 */
const totalCases = computed(
  () =>
    snapshot.value?.groups.reduce(
      (sum, group) => sum + group.cases.length,
      0,
    ) ?? 0,
)
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      class="history-drawer-backdrop"
      @click="emit('close')"
    />
    <aside
      v-if="open"
      class="history-drawer"
      :aria-label="$t('problemEditor.revisionHistory')"
    >
      <header class="history-drawer-head">
        <h2>{{ $t('problemEditor.revisionHistory') }}</h2>
        <button
          type="button"
          class="secondary"
          @click="emit('close')"
        >
          {{ $t('common.cancel') }}
        </button>
      </header>

      <div class="history-drawer-body">
        <!-- 修订列表 -->
        <div class="history-list">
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
          <p
            v-if="revisions.length === 0"
            class="muted"
          >
            {{ $t('common.empty') }}
          </p>
        </div>

        <!-- 只读预览 -->
        <div
          v-if="selected"
          class="history-preview"
        >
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
              v-if="availableContents(selected.locales).length > 1"
              v-model="previewLocale"
              class="history-locale-select"
            >
              <option
                v-for="item in availableContents(selected.locales)"
                :key="item.locale"
                :value="item.locale"
              >
                {{ item.locale === 'zh-CN' ? $t('locale.zhCN') : item.locale === 'en-US' ? $t('locale.enUS') : item.locale }}
              </option>
            </select>
            <h3 class="history-title">
              {{ content?.title }}
            </h3>
            <StatementRenderer
              v-if="content"
              :key="selected.id + content.locale"
              :content="content"
            />
            <p
              v-else
              class="muted"
            >
              {{ $t('problem.noStatement') }}
            </p>
          </template>

          <!-- 配置 -->
          <dl
            v-else-if="previewTab === 'config'"
            class="history-config"
          >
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
          <div
            v-else
            class="history-testdata"
          >
            <p class="muted history-testdata-note">
              {{ $t('problemEditor.history.testdataNote') }}
            </p>
            <p v-if="snapshotLoading">
              {{ $t('common.loading') }}
            </p>
            <p
              v-else-if="snapshotError"
              role="alert"
            >
              {{ snapshotError }}
            </p>
            <template v-else-if="snapshot && snapshot.groups">
              <p class="muted">
                {{ $t('testdataWorkspace.count', { n: totalCases }) }}
                · #{{ snapshot.version }}
              </p>
              <div
                v-for="(group, index) in snapshot.groups ?? []"
                :key="index"
                class="history-td-group"
              >
                <strong>{{ group.name || `#${index + 1}` }}</strong>
                <span class="muted">
                  {{ group.cases.length }} {{ $t('problem.testdata') }} ·
                  {{ group.scoringType }}
                </span>
              </div>
            </template>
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
              @run="(reason: string) => selected && emit('restore', selected, reason)"
            />
          </div>
        </div>
      </div>
    </aside>
  </Teleport>
</template>

<style scoped>
.history-drawer-backdrop {
  position: fixed;
  inset: 0;
  z-index: 40;
  background: rgb(0 0 0 / 35%);
}
.history-drawer {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  z-index: 41;
  width: min(520px, 94vw);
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
