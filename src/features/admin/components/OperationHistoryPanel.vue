<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import ReasonAction from '../../../shared/components/ReasonAction.vue'
import PaginationBar from '../../../shared/components/PaginationBar.vue'
import { getApiErrorMessage } from '../../../shared/api/http'
import { useNotificationMessage } from '../../../shared/notifications/notifications'
import { useServerPagination } from '../../../shared/composables/useServerPagination'
import { useUserNames } from '../../../shared/user-names/useUserNames'
import { adminLogApi } from '../api'
import type { AdminOperation, LogFilters, LogActionOption } from '../types'
import AdminLogFilters from './AdminLogFilters.vue'
import AdminLogTable from './AdminLogTable.vue'

const emit = defineEmits<{ restored: [] }>()
const route = useRoute()
const router = useRouter()
const { t } = useI18n()
const restoring = ref(false)
const error = useNotificationMessage('error')
const { resolve: resolveUserName } = useUserNames()
const filters = ref<LogFilters>({})
const availableSources = ref<string[]>([])
const availableActions = ref<LogActionOption[]>([])
const { page, total, items, isLoading, hasError, pageCount, load, go } =
  useServerPagination<AdminOperation>({
    kind: 'users',
    urlSync: { route, router, key: 'operationsPage' },
    fetchPage: (page, pageSize) =>
      adminLogApi
        .operations({ ...filters.value, page, pageSize })
        .then((result) => {
          availableSources.value = result.availableSources ?? []
          availableActions.value = result.availableActions ?? []
          return result
        }),
  })

watch(filters, () => void load(1), { deep: true })

async function restore(id: string, reason: string) {
  if (restoring.value) return
  restoring.value = true
  try {
    await adminLogApi.rollback(id, reason)
    await load()
    emit('restored')
  } catch (cause) {
    error.value = getApiErrorMessage(cause)
  } finally {
    restoring.value = false
  }
}

function reload() {
  if (!restoring.value) return load()
}
defineExpose({ reload })
onMounted(() => void load())
</script>

<template>
  <section class="operation-history">
    <AdminLogFilters
      v-model="filters"
      mode="operations"
      :sources="availableSources"
      :actions="availableActions"
    />
    <p class="muted log-hint">
      {{ t('operationHistory.hint') }}
    </p>
    <div v-if="isLoading" class="log-state" role="status">
      {{ t('common.loading') }}
    </div>
    <div v-else-if="hasError" class="log-state" role="alert">
      {{ t('errors.requestFailed') }}
      <button class="secondary small-button" type="button" @click="reload">
        {{ t('common.retry') }}
      </button>
    </div>
    <div v-else-if="!items.length" class="log-state">
      {{ t('common.empty') }}
    </div>
    <AdminLogTable v-else :label="t('operationHistory.title')">
      <template #head>
        <th scope="col">
          {{ t('adminLogs.col.time') }}
        </th>
        <th scope="col">
          {{ t('adminLogs.col.source') }}
        </th>
        <th scope="col">
          {{ t('adminLogs.col.actor') }}
        </th>
        <th scope="col">
          {{ t('adminLogs.col.rows') }}
        </th>
        <th scope="col">
          {{ t('problemEditor.reason') }}
        </th>
        <th scope="col">
          {{ t('common.actions') }}
        </th>
      </template>
      <tr v-for="operation in items" :key="operation.id">
        <td class="mono log-time">
          {{ new Date(operation.occurredAt).toLocaleString() }}
        </td>
        <td class="log-type">
          <span v-for="source in operation.sources" :key="source"
            >{{ t(`adminLogs.source.${source}`) }}
          </span>
          <div class="mono">
            {{ operation.action }}
          </div>
        </td>
        <td class="log-actor" :title="operation.actorId">
          {{
            resolveUserName(operation.actorId) ?? operation.actorId.slice(0, 8)
          }}
        </td>
        <td>{{ operation.rows }}</td>
        <td class="log-reason">
          {{ operation.reason || '—' }}
        </td>
        <td class="log-actions">
          <ReasonAction
            v-if="operation.restorable !== false"
            :action-label="t('operationHistory.restore')"
            :auto-reason="t('operationHistory.reason')"
            button-class="secondary small-button"
            :disabled="restoring || isLoading"
            @run="restore(operation.id, $event)"
          />
        </td>
      </tr>
    </AdminLogTable>
    <PaginationBar
      :page="page"
      :pages="pageCount"
      :total="total"
      @update:page="go"
    />
  </section>
</template>
