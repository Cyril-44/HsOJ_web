<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import ReasonAction from '../../../shared/components/ReasonAction.vue'
import {
  getApiErrorMessage,
  http,
  unwrapResponse,
} from '../../../shared/api/http'
import { useNotificationMessage } from '../../../shared/notifications/notifications'

type Operation = {
  id: string
  actorId: string
  action: string
  reason: string
  occurredAt: string
  rows: number
}
const { t } = useI18n()
const items = ref<Operation[]>([])
const page = ref(1)
const total = ref(0)
const busy = ref(false)
const error = useNotificationMessage('error')
async function load(target = page.value) {
  busy.value = true
  try {
    const result = await unwrapResponse<{ items: Operation[]; total: number }>(
      http.get('/admin/operations', { params: { page: target, pageSize: 20 } }),
    )
    items.value = result.items
    total.value = result.total
    page.value = target
  } catch (cause) {
    error.value = getApiErrorMessage(cause)
  } finally {
    busy.value = false
  }
}
async function restore(id: string, reason: string) {
  busy.value = true
  try {
    await unwrapResponse(
      http.post(`/admin/operations/${id}/rollback`, { reason }),
    )
    await load()
  } catch (cause) {
    error.value = getApiErrorMessage(cause)
  } finally {
    busy.value = false
  }
}
onMounted(() => load())
</script>

<template>
  <section class="card stack-form">
    <h2>{{ t('operationHistory.title') }}</h2>
    <p class="muted">{{ t('operationHistory.hint') }}</p>
    <div
      v-for="operation in items"
      :key="operation.id"
      class="operation-history-row"
    >
      <div>
        <strong>{{
          t(
            `operationHistory.actions.${operation.action}`,
            t('operationHistory.change'),
          )
        }}</strong>
        <p class="muted">
          {{ new Date(operation.occurredAt).toLocaleString() }} ·
          {{ operation.reason }}
        </p>
      </div>
      <ReasonAction
        :action-label="t('operationHistory.restore')"
        :auto-reason="t('operationHistory.reason')"
        :disabled="busy"
        @run="restore(operation.id, $event)"
      />
    </div>
    <div class="button-row">
      <button
        class="secondary"
        :disabled="busy || page <= 1"
        @click="load(page - 1)"
      >
        ←
      </button>
      <span>{{ page }} / {{ Math.max(1, Math.ceil(total / 20)) }}</span>
      <button
        class="secondary"
        :disabled="busy || page * 20 >= total"
        @click="load(page + 1)"
      >
        →
      </button>
    </div>
  </section>
</template>

<style scoped>
.operation-history-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  border-bottom: 1px solid var(--border-color);
  padding: 0.75rem 0;
}
</style>
