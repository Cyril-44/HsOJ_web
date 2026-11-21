<script setup lang="ts">
import { computed, nextTick, ref, useId, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { useAuthStore } from '../features/auth/stores/auth'
import { adminLogApi, adminLogSettingsApi } from '../features/admin/api'
import type {
  AdminLogSettings,
  AuditEvent,
  LogFilters,
} from '../features/admin/types'
import { useUserNames } from '../shared/user-names/useUserNames'
import OperationHistoryPanel from '../features/admin/components/OperationHistoryPanel.vue'
import AdminLogTable from '../features/admin/components/AdminLogTable.vue'
import AdminLogFilters from '../features/admin/components/AdminLogFilters.vue'
import OperationTreeSelect from '../features/admin/components/OperationTreeSelect.vue'
import { applySelection } from '../features/admin/operation-tree'
import PaginationBar from '../shared/components/PaginationBar.vue'
import { useServerPagination } from '../shared/composables/useServerPagination'
import { getApiErrorMessage } from '../shared/api/http'
import { auditIpLine } from '../features/admin/log-presentation'

const auth = useAuthStore()
const route = useRoute()
const router = useRouter()
const { t, locale } = useI18n()
const isPlatformAdmin = computed(() => auth.user?.role === 'admin')
const activeTab = ref<'audit' | 'operations'>('audit')
const operationsVisited = ref(false)
const operationsPanel = ref<InstanceType<typeof OperationHistoryPanel> | null>(
  null,
)
const tabId = useId()
const filters = ref<LogFilters>({})
const catalog = ref<AdminLogSettings['catalog']>([])
const settings = ref<AdminLogSettings>()
const enabled = ref<Record<string, boolean>>({})
const settingsLoading = ref(false)
const settingsError = ref('')
const settingsSaving = ref(false)
const settingsDirty = computed(() =>
  settings.value?.catalog.some(
    (operation) =>
      enabled.value[operation.operationId] !==
      settings.value?.enabled[operation.operationId],
  ),
)
const selectedOperationIds = computed<string[]>({
  get: () => filters.value.operationIds?.split(',').filter(Boolean) ?? [],
  set: (value) => {
    filters.value = {
      ...filters.value,
      operationIds: value.join(',') || undefined,
    }
  },
})
const settingsSelected = computed<string[]>({
  get: () =>
    (settings.value?.catalog ?? [])
      .map((operation) => operation.operationId)
      .filter((id) => enabled.value[id]),
  set: (ids) => {
    enabled.value = applySelection(
      enabled.value,
      (settings.value?.catalog ?? []).map((operation) => operation.operationId),
      ids,
    )
  },
})
const operationFilterOpen = ref(false)
const anonymousActorID = '00000000-0000-0000-0000-000000000000'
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
  urlSync: { route, router },
  fetchPage: (page, pageSize) =>
    adminLogApi
      .events({
        operationIds: filters.value.operationIds,
        actorIds: filters.value.actorIds,
        from: filters.value.from,
        to: filters.value.to,
        page,
        pageSize,
      })
      .then((result) => {
        catalog.value = result.catalog ?? []
        return result
      }),
})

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
async function loadSettings() {
  if (settingsLoading.value || settingsSaving.value) return
  settingsLoading.value = true
  settingsError.value = ''
  try {
    settings.value = await adminLogSettingsApi.get()
    enabled.value = { ...settings.value.enabled }
  } catch (cause) {
    settingsError.value = getApiErrorMessage(cause)
  } finally {
    settingsLoading.value = false
  }
}
async function saveSettings() {
  if (!settings.value || !settingsDirty.value || settingsSaving.value) return
  settingsSaving.value = true
  settingsError.value = ''
  try {
    settings.value = await adminLogSettingsApi.update(
      settings.value.catalog,
      { ...enabled.value },
      settings.value.revisionNo,
    )
    enabled.value = { ...settings.value.enabled }
  } catch (cause) {
    settingsError.value = getApiErrorMessage(cause)
  } finally {
    settingsSaving.value = false
  }
}
watch(
  filters,
  () => {
    if (isPlatformAdmin.value) void load(1)
  },
  { deep: true },
)
watch(
  isPlatformAdmin,
  (allowed) => {
    if (allowed) {
      void load()
      void loadSettings()
    }
  },
  { immediate: true },
)
</script>

<template>
  <section class="page admin-logs">
    <div class="page-heading admin-toolbar">
      <button
        v-if="isPlatformAdmin"
        class="secondary"
        type="button"
        @click="refresh"
      >
        {{ $t('common.retry') }}
      </button>
    </div>
    <div v-if="!isPlatformAdmin" class="card status-card">
      {{ $t('adminLogs.adminOnly') }}
    </div>
    <section v-else class="card admin-logs-panel">
      <details
        class="audit-settings"
        @toggle="
          ($event.target as HTMLDetailsElement).open &&
          !settings &&
          loadSettings()
        "
      >
        <summary>{{ $t('adminLogs.settings') }}</summary>
        <p v-if="settingsError" class="status-card error" role="alert">
          {{ settingsError }}
        </p>
        <p v-if="settingsLoading" role="status">{{ $t('common.loading') }}</p>
        <div v-else-if="settings" class="audit-setting-list">
          <OperationTreeSelect
            v-model="settingsSelected"
            :items="settings.catalog"
            :label="$t('adminLogs.settings')"
            :disabled="settingsSaving"
          />
          <div class="admin-toolbar">
            <span class="muted">{{
              $t('adminLogs.settingsRevision', { n: settings.revisionNo })
            }}</span>
            <button
              type="button"
              :disabled="settingsSaving || !settingsDirty"
              @click="saveSettings"
            >
              {{ $t('common.save') }}
            </button>
          </div>
        </div>
      </details>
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
        <AdminLogFilters
          v-model="filters"
          mode="audit"
          :sources="[]"
          :actions="[]"
          :show-types="false"
        />
        <details
          class="operation-filter"
          :open="operationFilterOpen"
          @toggle="
            operationFilterOpen = ($event.target as HTMLDetailsElement).open
          "
        >
          <summary>
            <span class="operation-filter-title">{{
              $t('adminLogs.operations')
            }}</span>
            <span
              class="operation-filter-count"
              :class="{ active: selectedOperationIds.length }"
              >{{
                selectedOperationIds.length
                  ? $t('adminLogs.operationsSelected', {
                      n: selectedOperationIds.length,
                    })
                  : $t('adminLogs.operationsAll')
              }}</span
            >
            <button
              v-if="selectedOperationIds.length"
              type="button"
              class="operation-filter-reset"
              @click.prevent.stop="selectedOperationIds = []"
            >
              {{ $t('operationTree.clear') }}
            </button>
          </summary>
          <OperationTreeSelect
            v-if="operationFilterOpen"
            v-model="selectedOperationIds"
            :items="catalog"
            :label="$t('adminLogs.operations')"
            show-selected
          />
        </details>
        <div v-if="isLoading" class="log-state" role="status">
          {{ $t('common.loading') }}
        </div>
        <div v-else-if="hasError" class="log-state" role="alert">
          {{ $t('errors.requestFailed') }}
          <button class="secondary small-button" type="button" @click="load()">
            {{ $t('common.retry') }}
          </button>
        </div>
        <div v-else-if="events.length === 0" class="log-state">
          {{ $t('common.empty') }}
        </div>
        <AdminLogTable v-else :label="$t('adminLogs.auditTab')">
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
              {{ $t('adminLogs.col.requestId') }}
            </th>
          </template>
          <tr v-for="event in events" :key="event.id">
            <td class="mono log-time">
              {{ new Date(event.occurredAt).toLocaleString() }}
            </td>
            <td class="log-type">
              {{ event.type }}
            </td>
            <td class="log-actor" :title="event.actorId || ''">
              {{
                !event.actorId || event.actorId === anonymousActorID
                  ? $t('adminLogs.unauthenticated')
                  : (resolveUserName(event.actorId) ??
                    event.actorId.slice(0, 8))
              }}
            </td>
            <td class="log-summary">
              <div class="log-summary-main">
                {{ event.detail?.path || '—' }} ·
                {{ event.detail?.outcome || '—'
                }}<span v-if="event.statusCode">
                  · HTTP {{ event.statusCode }}</span
                >
              </div>
              <div
                v-if="auditIpLine(event, t, locale)"
                class="muted mono log-meta"
              >
                {{ auditIpLine(event, t, locale) }}
              </div>
            </td>
            <td class="log-reason">{{ event.requestId || '—' }}</td>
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
        <OperationHistoryPanel v-if="operationsVisited" ref="operationsPanel" />
      </div>
    </section>
  </section>
</template>

<style scoped>
.admin-logs-panel {
  min-width: 0;
  padding: 0 16px 14px;
}
.audit-settings {
  padding: 12px 0;
  border-bottom: 1px solid var(--border);
}
.audit-settings summary {
  cursor: pointer;
  font-weight: 650;
}
.audit-setting-list {
  display: grid;
  gap: 10px;
  margin: 12px 0 0;
}
.operation-filter {
  margin: 8px 0;
}
.operation-filter summary {
  display: flex;
  align-items: center;
  gap: 8px;
  width: fit-content;
  max-width: 100%;
  min-height: 32px;
  padding: 4px 10px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface-raised);
  font-size: 0.82rem;
  cursor: pointer;
  list-style: none;
  user-select: none;
}
.operation-filter summary::-webkit-details-marker {
  display: none;
}
.operation-filter summary::before {
  width: 6px;
  height: 6px;
  border-right: 1.5px solid var(--muted);
  border-bottom: 1.5px solid var(--muted);
  content: '';
  transform: rotate(-45deg);
  transition: transform 0.15s ease;
}
.operation-filter[open] summary::before {
  transform: rotate(45deg);
}
.operation-filter[open] summary {
  margin-bottom: 8px;
}
.operation-filter-title {
  font-weight: 600;
}
.operation-filter-count {
  padding: 1px 8px;
  border-radius: 999px;
  background: var(--surface-muted);
  color: var(--muted);
  font-size: 0.74rem;
}
.operation-filter-count.active {
  background: var(--primary-soft);
  color: var(--primary);
}
.operation-filter-reset {
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--primary);
  font-size: 0.76rem;
  cursor: pointer;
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
