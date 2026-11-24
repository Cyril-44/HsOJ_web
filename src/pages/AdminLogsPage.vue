<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { useAuthStore } from '../features/auth/stores/auth'
import { ADMIN_CAPABILITIES, hasAdminCapability } from '../features/admin/capabilities'
import { adminLogApi, adminLogSettingsApi } from '../features/admin/api'
import type {
  AdminLogSettings,
  AuditEvent,
  LogFilters,
} from '../features/admin/types'
import { useUserNames } from '../shared/user-names/useUserNames'
import AdminLogTable from '../features/admin/components/AdminLogTable.vue'
import AdminLogFilters from '../features/admin/components/AdminLogFilters.vue'
import OperationTreeSelect from '../features/admin/components/OperationTreeSelect.vue'
import { applySelection } from '../features/admin/operation-tree'
import PaginationBar from '../shared/components/PaginationBar.vue'
import { useServerPagination } from '../shared/composables/useServerPagination'
import { getApiErrorMessage } from '../shared/api/http'
import { useNotificationMessage } from '../shared/notifications/notifications'
import {
  auditIpLine,
  auditStatusTone,
  splitAuditType,
} from '../features/admin/log-presentation'

const auth = useAuthStore()
const route = useRoute()
const router = useRouter()
const { t, locale } = useI18n()
const isPlatformAdmin = computed(() => auth.user?.role === 'admin')
const canViewLogs = computed(() => hasAdminCapability(auth.user, ADMIN_CAPABILITIES.logs))
const filters = ref<LogFilters>({})
const catalog = ref<AdminLogSettings['catalog']>([])
const settings = ref<AdminLogSettings>()
const enabled = ref<Record<string, boolean>>({})
const settingsLoading = ref(false)
const settingsError = useNotificationMessage('error')
const settingsSuccess = useNotificationMessage('success')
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
        statusCodes: filters.value.statusCodes,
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

function auditRowClass(event: AuditEvent) {
  const tone = auditStatusTone(event)
  return tone === 'client-error' || tone === 'server-error'
    ? `log-row--${tone}`
    : undefined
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
  settingsSuccess.value = ''
  try {
    settings.value = await adminLogSettingsApi.update(
      settings.value.catalog,
      { ...enabled.value },
      settings.value.revisionNo,
    )
    enabled.value = { ...settings.value.enabled }
    settingsSuccess.value = t('adminLogs.settingsSaved')
  } catch (cause) {
    settingsError.value = getApiErrorMessage(cause)
  } finally {
    settingsSaving.value = false
  }
}
watch(
  filters,
  () => {
    if (canViewLogs.value) void load(1)
  },
  { deep: true },
)
watch(
  isPlatformAdmin,
  (allowed) => {
    if (canViewLogs.value) {
      void load()
      if (isPlatformAdmin.value) void loadSettings()
    }
  },
  { immediate: true },
)
</script>

<template>
  <section class="page admin-logs">
    <div v-if="!canViewLogs" class="card status-card">
      {{ $t('adminLogs.adminOnly') }}
    </div>
    <section v-else class="card admin-logs-panel">
      <template v-if="isPlatformAdmin">
      <details
        class="audit-settings"
        @toggle="
          ($event.target as HTMLDetailsElement).open &&
          !settings &&
          loadSettings()
        "
      >
        <summary>{{ $t('adminLogs.settings') }}</summary>
        <template v-if="settingsLoading" />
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
      </template>
      <div class="audit-log-content">
        <AdminLogFilters v-model="filters" />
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
        <template v-if="isLoading" />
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
              {{ $t('adminLogs.col.type') }}
            </th>
            <th scope="col">
              {{ $t('adminLogs.col.actor') }}
            </th>
            <th scope="col">
              {{ $t('adminLogs.col.detail') }}
            </th>
            <th scope="col">
              {{ $t('adminLogs.col.requestId') }}
            </th>
          </template>
          <tr
            v-for="event in events"
            :key="event.id"
            :class="auditRowClass(event)"
          >
            <td class="mono log-time">
              {{ new Date(event.occurredAt).toLocaleString() }}
            </td>
            <td class="log-type mono">
              <template v-if="splitAuditType(event)">
                <span
                  class="log-method"
                  :class="`method-${splitAuditType(event)!.method.toLowerCase()}`"
                  >{{ splitAuditType(event)!.method }}</span
                >{{ ' '
                }}<span class="log-path">{{
                  splitAuditType(event)!.path
                }}</span>
              </template>
              <template v-else>
                {{ event.type }}
              </template>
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
                <span
                  class="log-outcome"
                  :class="`log-status--${auditStatusTone(event)}`"
                  >{{ event.detail?.outcome || '—' }}</span
                ><template v-if="event.statusCode"
                  ><span class="log-status-sep"> · </span
                  ><span
                    class="mono log-status-badge"
                    :class="`log-status--${auditStatusTone(event)}`"
                    >HTTP {{ event.statusCode }}</span
                  ></template
                >
              </div>
              <div v-if="event.detail?.reason" class="log-summary-reason">
                {{ event.detail.reason }}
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
.log-state {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 24px 0;
  color: var(--muted);
  font-size: 0.85rem;
}
.log-method {
  --method-accent: #64748b;
  --method-fg: light-dark(#475569, #cbd5e1);
  display: inline-block;
  padding: 1px 6px;
  border: 1px solid color-mix(in srgb, var(--method-accent) 38%, transparent);
  border-radius: 5px;
  background: color-mix(in srgb, var(--method-accent) 13%, transparent);
  color: var(--method-fg);
  font-size: 0.72rem;
  font-weight: 700;
  letter-spacing: 0.03em;
  line-height: 1.35;
}
.log-method.method-get {
  --method-accent: #16a34a;
  --method-fg: light-dark(#15803d, #4ade80);
}
.log-method.method-post {
  --method-accent: #2563eb;
  --method-fg: light-dark(#1d4ed8, #60a5fa);
}
.log-method.method-put {
  --method-accent: #d97706;
  --method-fg: light-dark(#b45309, #fbbf24);
}
.log-method.method-patch {
  --method-accent: #9333ea;
  --method-fg: light-dark(#7e22ce, #c084fc);
}
.log-method.method-delete {
  --method-accent: #dc2626;
  --method-fg: light-dark(#b91c1c, #f87171);
}
.log-method.method-head,
.log-method.method-options {
  --method-accent: #0891b2;
  --method-fg: light-dark(#0e7490, #22d3ee);
}
.log-status-sep {
  color: var(--muted);
}
.log-outcome {
  font-weight: 600;
}
.log-status-badge {
  display: inline-block;
  padding: 1px 7px;
  border: 1px solid transparent;
  border-radius: 999px;
  font-size: 0.72rem;
  font-weight: 600;
  line-height: 1.35;
}
.log-outcome.log-status--success {
  color: light-dark(#15803d, #4ade80);
}
.log-status-badge.log-status--success {
  border-color: color-mix(in srgb, #16a34a 32%, transparent);
  background: color-mix(in srgb, #16a34a 12%, transparent);
  color: light-dark(#15803d, #4ade80);
}
.log-outcome.log-status--info,
.log-outcome.log-status--redirect {
  color: light-dark(#0369a1, #38bdf8);
}
.log-status-badge.log-status--info,
.log-status-badge.log-status--redirect {
  border-color: color-mix(in srgb, #0284c7 34%, transparent);
  background: color-mix(in srgb, #0284c7 12%, transparent);
  color: light-dark(#0369a1, #38bdf8);
}
.log-outcome.log-status--client-error {
  color: light-dark(#c2410c, #fdba74);
  font-weight: 700;
}
.log-status-badge.log-status--client-error {
  border-color: light-dark(#c2410c, #fb923c);
  background: light-dark(#ea580c, #c2410c);
  color: #ffffff;
  font-weight: 700;
}
.log-outcome.log-status--server-error {
  color: light-dark(#b91c1c, #fca5a5);
  font-weight: 700;
}
.log-status-badge.log-status--server-error {
  border-color: light-dark(#b91c1c, #f87171);
  background: light-dark(#dc2626, #b91c1c);
  color: #ffffff;
  font-weight: 700;
}
.log-outcome.log-status--neutral {
  color: var(--muted);
}
.log-status-badge.log-status--neutral {
  border-color: var(--border);
  background: var(--surface-muted);
  color: var(--muted);
}
.admin-logs-panel tr.log-row--client-error {
  background: light-dark(
    #fff7ed,
    color-mix(in srgb, #f97316 11%, transparent)
  );
}
.admin-logs-panel tr.log-row--client-error:hover {
  background: light-dark(
    #ffedd5,
    color-mix(in srgb, #f97316 17%, transparent)
  );
}
.admin-logs-panel tr.log-row--client-error td:first-child {
  box-shadow: inset 3px 0 0 light-dark(#ea580c, #fb923c);
}
.admin-logs-panel tr.log-row--server-error {
  background: light-dark(
    #fef2f2,
    color-mix(in srgb, #ef4444 12%, transparent)
  );
}
.admin-logs-panel tr.log-row--server-error:hover {
  background: light-dark(
    #fee2e2,
    color-mix(in srgb, #ef4444 18%, transparent)
  );
}
.admin-logs-panel tr.log-row--server-error td:first-child {
  box-shadow: inset 3px 0 0 light-dark(#dc2626, #f87171);
}
</style>
