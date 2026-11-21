<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useAuthStore } from '../features/auth/stores/auth'
import { recaptchaAdminApi } from '../features/admin/api'
import ReasonAction from '../shared/components/ReasonAction.vue'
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
const groups = computed(() => {
  const grouped = new Map<string, RecaptchaOperation[]>()
  for (const operation of settings.value?.catalog ?? []) {
    const family = operation.family || 'other'
    grouped.set(family, [...(grouped.get(family) ?? []), operation])
  }
  return [...grouped.entries()]
})
const dirty = computed(() =>
  settings.value?.catalog.some(
    (operation) =>
      operation.captcha &&
      enabled.value[operation.operationId] !==
        settings.value?.revision.enabled[operation.operationId],
  ),
)

function defaultEnabled(operation: RecaptchaOperation) {
  return operation.captcha?.defaultEnabled ?? false
}
function setDefaults() {
  for (const operation of settings.value?.catalog ?? [])
    if (operation.captcha)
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
      <div class="captcha-groups">
        <fieldset
          v-for="[family, operations] in groups"
          :key="family"
          :disabled="saving"
          class="captcha-group"
        >
          <legend>{{ family }}</legend>
          <div
            v-for="operation in operations"
            :key="operation.operationId"
            class="captcha-operation"
          >
            <label v-if="operation.captcha" class="checkbox-label">
              <input v-model="enabled[operation.operationId]" type="checkbox" />
              <span
                >{{ operation.operationId
                }}<small class="muted"
                  >{{ operation.captcha.action }} · V{{
                    operation.captcha.version
                  }}</small
                ></span
              >
            </label>
            <span v-else class="muted"
              >{{ operation.operationId }} ·
              {{ $t('adminRecaptcha.exempt') }}</span
            >
            <code class="operation-route"
              >{{ operation.method.toUpperCase() }} {{ operation.path }}</code
            >
          </div>
        </fieldset>
      </div>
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
.captcha-groups {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 300px), 1fr));
  gap: 12px;
}
.captcha-group {
  min-width: 0;
  margin: 0;
  padding: 10px 12px;
  border: 1px solid var(--border);
  border-radius: 8px;
}
.captcha-group legend {
  padding: 0 5px;
  font-weight: 700;
}
.captcha-operation {
  display: grid;
  gap: 2px;
  padding: 8px 0;
  border-bottom: 1px solid var(--border);
}
.captcha-operation:last-child {
  border-bottom: 0;
}
.captcha-operation .checkbox-label {
  align-items: flex-start;
  gap: 8px;
}
.captcha-operation small {
  display: block;
  font-size: 0.72rem;
}
.operation-route {
  overflow-wrap: anywhere;
  white-space: normal;
  font-size: 0.72rem;
}
</style>
