<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { useAuthStore } from '../features/auth/stores/auth'
import {
  ADMIN_CAPABILITIES,
  hasAdminCapability,
} from '../features/admin/capabilities'
import BatchMonitor from '../features/contest/components/BatchMonitor.vue'
import ReasonAction from '../shared/components/ReasonAction.vue'
import { contestApi } from '../features/contest/api'
import type { ContestBatch, BatchReadQuery } from '../features/contest/types'
import { notify } from '../shared/notifications/notifications'
import { getApiErrorMessage } from '../shared/api/http'

const route = useRoute(),
  router = useRouter()
const { t } = useI18n()
const auth = useAuthStore()
const canViewAdminSubmissions = computed(() =>
  hasAdminCapability(auth.user, ADMIN_CAPABILITIES.submissions),
)
const batchId = computed(() => String(route.params.batchId))
const batch = ref<ContestBatch>()
const monitor = ref<InstanceType<typeof BatchMonitor>>()
const initialView = computed(() =>
  route.query.tab === 'logs'
    ? 'results'
    : route.query.tab === 'skipped'
      ? 'skipped'
      : 'standings',
)
const returnTo = computed(() =>
  typeof route.query.returnTo === 'string' &&
  route.query.returnTo.startsWith('/admin/submissions')
    ? route.query.returnTo
    : '/admin/submissions?kind=batch',
)
const terminating = ref(false)
const canTerminate = computed(
  () =>
    batch.value?.id === batchId.value &&
    (batch.value.canTerminate || auth.user?.role === 'admin') &&
    ['preparing', 'queued', 'running'].includes(batch.value.status),
)
function changeView(view: BatchReadQuery['view']) {
  void router.replace({
    query: {
      ...route.query,
      tab:
        view === 'standings'
          ? undefined
          : view === 'results'
            ? 'logs'
            : 'skipped',
    },
  })
}
async function terminateBatch(reason: string) {
  const current = batch.value
  if (!current || !canTerminate.value || terminating.value) return
  terminating.value = true
  try {
    await contestApi.terminateBatchTest(current.contestId, current.id, reason)
    if (batchId.value === current.id) {
      monitor.value?.reload()
      notify(t('adminBatch.terminated'), 'success')
    }
  } catch (cause) {
    notify(getApiErrorMessage(cause), 'error')
  } finally {
    terminating.value = false
  }
}
</script>
<template>
  <section v-if="canViewAdminSubmissions" class="page admin-batch-page">
    <header class="batch-heading">
      <RouterLink class="back-link" :to="returnTo"
        >← {{ t('common.back') }}</RouterLink
      >
      <h2>
        {{
          batch?.id === batchId
            ? batch.name || batch.contestTitle
            : t('adminBatch.title')
        }}
      </h2>
      <span
        v-if="batch?.id === batchId"
        class="batch-status"
        :class="`is-${batch.status}`"
        >{{ t(`contest.batch.status.${batch.status}`) }}</span
      >
      <ReasonAction
        v-if="canTerminate"
        :action-label="t('adminBatch.terminate')"
        :auto-reason="t('adminBatch.terminateReason')"
        button-class="danger"
        :disabled="terminating"
        @run="terminateBatch"
      />
    </header>
    <p v-if="batch?.id === batchId" class="batch-summary">
      <template
        v-if="
          batch.name && batch.contestTitle && batch.name !== batch.contestTitle
        "
        >{{ batch.contestTitle }} ·
      </template>
      {{ batch.ownerName }} · {{ batch.totalContestants }}
      {{ t('adminBatch.contestants') }} · {{ batch.totalSolutions }}
      {{ t('adminBatch.solutions') }} · {{ batch.skippedCount }}
      {{ t('adminBatch.skipped') }}
    </p>
    <BatchMonitor
      :key="batchId"
      ref="monitor"
      :batch-id="batchId"
      :initial-view="initialView"
      @snapshot="batch = $event"
      @view="changeView"
    />
  </section>
</template>

<style scoped>
.admin-batch-page {
  display: grid;
  gap: 12px;
  min-width: 0;
}
.batch-heading {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.batch-heading h2 {
  margin: 0;
  font-size: 1.15rem;
}
.batch-status {
  border-radius: 999px;
  padding: 3px 9px;
  font-size: 0.8rem;
  font-weight: 600;
}
.batch-status.is-queued {
  color: #64748b;
  background: color-mix(in srgb, #64748b 14%, transparent);
}
.batch-status.is-running {
  color: light-dark(#0284c7, #38bdf8);
  background: color-mix(in srgb, #38bdf8 16%, transparent);
}
.batch-status.is-preparing {
  color: light-dark(#b45309, #fbbf24);
  background: color-mix(in srgb, #f59e0b 16%, transparent);
}
.batch-status.is-done {
  color: #15803d;
  background: color-mix(in srgb, #22c55e 14%, transparent);
}
.batch-status.is-failed {
  color: light-dark(#dc2626, #f87171);
  background: color-mix(in srgb, #ef4444 14%, transparent);
}
.batch-status.is-terminated {
  color: #64748b;
  background: color-mix(in srgb, #64748b 14%, transparent);
}
.batch-summary {
  margin: 0;
  color: var(--muted);
}
</style>
