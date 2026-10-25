<script setup lang="ts">
import { computed, nextTick, ref, useId, watch } from 'vue'
import { useAuthStore } from '../features/auth/stores/auth'
import { adminLogApi } from '../features/admin/api'
import type { AuditEvent } from '../features/admin/types'
import { useUserNames } from '../shared/user-names/useUserNames'
import OperationHistoryPanel from '../features/admin/components/OperationHistoryPanel.vue'
import AdminLogTable from '../features/admin/components/AdminLogTable.vue'
import AdminTabs from '../features/admin/components/AdminTabs.vue'
import PaginationBar from '../shared/components/PaginationBar.vue'
import { useServerPagination } from '../shared/composables/useServerPagination'

const auth = useAuthStore()
const isPlatformAdmin = computed(() => auth.user?.role === 'admin')
const activeTab = ref<'audit' | 'operations'>('audit')
const operationsVisited = ref(false)
const operationsPanel = ref<InstanceType<typeof OperationHistoryPanel> | null>(
  null,
)
const tabId = useId()
const availableSources = ref<string[]>([])
const enabledSources = ref<Set<string>>(new Set())
const sourceLabelKey = (source: string) => `adminLogs.source.${source}`
const { resolve: resolveUserName } = useUserNames()

const {
  page,
  total,
  items: events,
  isLoading,
  hasError,
  pageCount,
  load,
  go,
} = useServerPagination<AuditEvent>({
  kind: 'users',
  fetchPage: (page, pageSize) =>
    adminLogApi
      .events({
        sources: enabledSources.value.size
          ? [...enabledSources.value].join(',')
          : undefined,
        page,
        pageSize,
      })
      .then((result) => {
        availableSources.value = result.availableSources ?? []
        return result
      }),
})

function toggleSource(source: string, checked: boolean) {
  const next = new Set(enabledSources.value)
  if (checked) next.add(source)
  else next.delete(source)
  enabledSources.value = next
}
function selectTab(tab: 'audit' | 'operations') {
  if (tab === 'operations') operationsVisited.value = true
  activeTab.value = tab
}
async function moveTab(event: KeyboardEvent, target?: 'audit' | 'operations') {
  const tabList = (event.currentTarget as HTMLElement).parentElement
  selectTab(target ?? (activeTab.value === 'audit' ? 'operations' : 'audit'))
  await nextTick()
  tabList?.querySelector<HTMLElement>('[aria-selected=true]')?.focus()
}
function refresh() {
  if (activeTab.value === 'operations') void operationsPanel.value?.reload()
  else void load()
}
watch(enabledSources, () => {
  if (isPlatformAdmin.value) void load(1)
})
watch(
  isPlatformAdmin,
  (allowed) => {
    if (allowed) void load(1)
  },
  { immediate: true },
)
</script>

<template>
  <section class="page admin-logs">
    <div class="page-heading">
      <div>
        <p class="eyebrow">
          {{ $t('nav.admin') }}
        </p>
        <h1>{{ $t('adminLogs.title') }}</h1>
      </div>
      <button
        v-if="isPlatformAdmin"
        class="secondary"
        type="button"
        @click="refresh"
      >
        {{ $t('common.retry') }}
      </button>
    </div>
    <AdminTabs />
    <div
      v-if="!isPlatformAdmin"
      class="card status-card"
    >
      {{ $t('adminLogs.adminOnly') }}
    </div>
    <section
      v-else
      class="card admin-logs-panel"
    >
      <div
        class="tabs log-tabs"
        role="tablist"
        :aria-label="$t('adminLogs.title')"
      >
        <button
          v-for="tab in ['audit', 'operations'] as const"
          :id="`${tabId}-${tab}-tab`"
          :key="tab"
          role="tab"
          type="button"
          :class="{ active: activeTab === tab }"
          :aria-selected="activeTab === tab"
          :aria-controls="`${tabId}-${tab}-panel`"
          :tabindex="activeTab === tab ? 0 : -1"
          @click="selectTab(tab)"
          @keydown.right.prevent="moveTab"
          @keydown.left.prevent="moveTab"
          @keydown.home.prevent="moveTab($event, 'audit')"
          @keydown.end.prevent="moveTab($event, 'operations')"
        >
          {{
            $t(
              tab === 'audit' ? 'adminLogs.auditTab' : 'operationHistory.title',
            )
          }}
        </button>
      </div>
      <div
        v-show="activeTab === 'audit'"
        :id="`${tabId}-audit-panel`"
        role="tabpanel"
        :aria-labelledby="`${tabId}-audit-tab`"
      >
        <div class="admin-logs-sources">
          <span class="admin-logs-sources-label">{{
            $t('adminLogs.sources')
          }}</span>
          <label
            v-for="source in availableSources"
            :key="source"
            class="checkbox-label admin-log-source"
          >
            <input
              type="checkbox"
              :checked="enabledSources.has(source)"
              @change="
                toggleSource(
                  source,
                  ($event.target as HTMLInputElement).checked,
                )
              "
            >
            {{ $t(sourceLabelKey(source)) }}
          </label>
          <span class="muted admin-logs-sources-hint">{{
            $t('adminLogs.sourcesHint')
          }}</span>
        </div>
        <div
          v-if="isLoading"
          class="log-state"
          role="status"
        >
          {{ $t('common.loading') }}
        </div>
        <div
          v-else-if="hasError"
          class="log-state"
          role="alert"
        >
          {{ $t('errors.requestFailed') }}
          <button
            class="secondary small-button"
            type="button"
            @click="load()"
          >
            {{ $t('common.retry') }}
          </button>
        </div>
        <div
          v-else-if="events.length === 0"
          class="log-state"
        >
          {{ $t('common.empty') }}
        </div>
        <AdminLogTable
          v-else
          :label="$t('adminLogs.auditTab')"
        >
          <template #head>
            <th scope="col">
              {{ $t('adminLogs.col.time') }}
            </th>
            <th scope="col">
              {{ $t('adminLogs.col.source') }}
            </th>
            <th scope="col">
              {{ $t('adminLogs.col.actor') }}
            </th>
            <th scope="col">
              {{ $t('adminLogs.col.summary') }}
            </th>
            <th scope="col">
              {{ $t('problemEditor.reason') }}
            </th>
          </template>
          <tr
            v-for="event in events"
            :key="event.id"
          >
            <td class="mono log-time">
              {{ new Date(event.occurredAt).toLocaleString() }}
            </td>
            <td class="log-type">
              {{ $t(sourceLabelKey(event.source)) }}
            </td>
            <td
              class="log-actor"
              :title="event.actorId"
            >
              {{ resolveUserName(event.actorId) ?? event.actorId.slice(0, 8) }}
            </td>
            <td class="log-summary">
              {{ event.summary }}
              <span
                v-if="event.targetId"
                class="muted mono log-target"
                :title="event.targetId"
              >{{ event.targetId.slice(0, 12) }}</span>
            </td>
            <td class="log-reason">
              {{ event.reason || '—' }}
            </td>
          </tr>
        </AdminLogTable>
        <PaginationBar
          :page="page"
          :pages="pageCount"
          :total="total"
          @update:page="go"
        />
      </div>
      <div
        v-show="activeTab === 'operations'"
        :id="`${tabId}-operations-panel`"
        role="tabpanel"
        :aria-labelledby="`${tabId}-operations-tab`"
      >
        <OperationHistoryPanel
          v-if="operationsVisited"
          ref="operationsPanel"
          @restored="load()"
        />
      </div>
    </section>
  </section>
</template>

<style scoped>
.admin-logs-panel {
  min-width: 0;
  padding: 0 16px 14px;
}
.log-tabs {
  margin: 0 -16px;
  padding: 0 16px;
  gap: 18px;
  border-bottom: 1px solid var(--border);
}
.log-tabs button {
  padding: 11px 0;
  border: 0;
  border-bottom: 2px solid transparent;
  border-radius: 0;
  background: transparent;
  color: var(--muted);
  font-size: 0.85rem;
}
.log-tabs button.active {
  border-bottom-color: var(--primary);
  background: transparent;
  color: var(--primary);
}
.admin-logs-sources {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 14px;
  padding: 12px 0;
  font-size: 0.8rem;
}
.admin-logs-sources-label {
  font-weight: 600;
}
.admin-log-source {
  min-height: auto;
}
.admin-logs-sources-hint {
  font-size: 0.75rem;
}
.admin-logs-panel :deep(.log-hint) {
  margin: 0;
  padding: 12px 0;
  font-size: 0.8rem;
  line-height: 1.5;
}
.admin-logs-panel :deep(.log-state) {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 24px 0;
  color: var(--muted);
  font-size: 0.85rem;
}
</style>
