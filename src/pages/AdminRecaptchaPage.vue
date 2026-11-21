<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useAuthStore } from '../features/auth/stores/auth'
import { recaptchaAdminApi } from '../features/admin/api'
import ReasonAction from '../shared/components/ReasonAction.vue'
import OperationTreeSelect from '../features/admin/components/OperationTreeSelect.vue'
import {
  applySelection,
  type OperationTreeItem,
} from '../features/admin/operation-tree'
import { getApiErrorMessage } from '../shared/api/http'
import {
  setRecaptchaSettings,
  type RecaptchaOperation,
  type RecaptchaSettings,
} from '../shared/domain/recaptcha-settings'

const { t } = useI18n()
const auth = useAuthStore()
const allowed = computed(() => auth.user?.role === 'admin')
const settings = ref<RecaptchaSettings>()
const enabled = ref<Record<string, boolean>>({})
const loading = ref(false)
const saving = ref(false)
const error = ref('')
const success = ref('')
const configurableOperations = computed(() =>
  (settings.value?.catalog ?? []).filter(
    (
      operation,
    ): operation is RecaptchaOperation & {
      captcha: NonNullable<RecaptchaOperation['captcha']>
    } => Boolean(operation.captcha),
  ),
)
const treeItems = computed<OperationTreeItem[]>(() =>
  configurableOperations.value.map((operation) => ({
    operationId: operation.operationId,
    method: operation.method,
    path: operation.path,
    family: operation.family,
    badge: operation.captcha.version === 2 ? 'V2' : undefined,
    detail: `${operation.captcha.action} · V${operation.captcha.version}`,
  })),
)
const policyIds = computed(() =>
  treeItems.value.map((item) => item.operationId),
)
const selectedIds = computed<string[]>({
  get: () => policyIds.value.filter((id) => enabled.value[id]),
  set: (ids) => {
    enabled.value = applySelection(enabled.value, policyIds.value, ids)
  },
})
const dirty = computed(() =>
  configurableOperations.value.some(
    (operation) =>
      enabled.value[operation.operationId] !==
      settings.value?.revision.enabled[operation.operationId],
  ),
)

function defaultEnabled(operation: RecaptchaOperation) {
  return operation.captcha?.defaultEnabled ?? false
}
function setDefaults() {
  for (const operation of configurableOperations.value)
    enabled.value[operation.operationId] = defaultEnabled(operation)
}

async function load() {
  if (!allowed.value || loading.value || saving.value) return
  loading.value = true
  error.value = ''
  try {
    const value = await recaptchaAdminApi.get()
    settings.value = value
    enabled.value = { ...value.revision.enabled }
    setRecaptchaSettings(value)
  } catch (cause) {
    error.value = getApiErrorMessage(cause)
  } finally {
    loading.value = false
  }
}

async function save(reason: string) {
  if (!settings.value || saving.value || !dirty.value) return
  saving.value = true
  error.value = ''
  success.value = ''
  try {
    const revision = await recaptchaAdminApi.update(
      { ...enabled.value },
      settings.value.revision.revisionNo,
      reason,
    )
    settings.value = { ...settings.value, revision }
    enabled.value = { ...revision.enabled }
    setRecaptchaSettings(settings.value)
    success.value = t('adminRecaptcha.saved')
  } catch (cause) {
    error.value = getApiErrorMessage(cause)
  } finally {
    saving.value = false
  }
}

watch(allowed, (value) => value && void load(), { immediate: true })
</script>

<template>
  <section class="page">
    <div class="page-heading admin-toolbar">
      <button
        v-if="allowed"
        type="button"
        class="secondary"
        :disabled="loading || saving"
        @click="load"
      >
        {{ $t('common.retry') }}
      </button>
    </div>
    <div v-if="!allowed" class="card status-card">
      {{ $t('adminLogs.adminOnly') }}
    </div>
    <div v-else-if="loading" class="card status-card">
      {{ $t('common.loading') }}
    </div>
    <section v-else-if="settings" class="card stack-form">
      <p class="muted">{{ $t('adminRecaptcha.hint') }}</p>
      <p v-if="!settings.deploymentEnabled" role="status">
        {{ $t('adminRecaptcha.deploymentDisabled') }}
      </p>
      <p v-if="error" class="status-card error" role="alert">{{ error }}</p>
      <p v-if="success" class="status-card success" role="status">
        {{ success }}
      </p>
      <OperationTreeSelect
        v-model="selectedIds"
        class="captcha-tree"
        :items="treeItems"
        :label="$t('adminRecaptcha.title')"
        :disabled="saving"
      />
      <p class="muted captcha-legend">{{ $t('adminRecaptcha.legend') }}</p>
      <p class="muted">
        {{ $t('adminRecaptcha.revision', { n: settings.revision.revisionNo }) }}
      </p>
      <div class="button-row">
        <ReasonAction
          :action-label="$t('common.save')"
          :auto-reason="$t('adminRecaptcha.saveReason')"
          :disabled="saving || !dirty"
          @run="save($event)"
        />
        <button
          type="button"
          class="secondary"
          :disabled="saving"
          @click="setDefaults"
        >
          {{ $t('adminRecaptcha.defaults') }}
        </button>
      </div>
    </section>
  </section>
</template>

<style scoped>
.captcha-legend {
  margin: -6px 0 0;
  font-size: 0.76rem;
}
</style>
