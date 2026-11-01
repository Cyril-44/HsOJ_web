<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { loginSettingsApi } from '../api'
import type { LoginSettingsRevision } from '../types'
import ReasonAction from '../../../shared/components/ReasonAction.vue'
import { getApiErrorMessage } from '../../../shared/api/http'
import { useNotificationMessage } from '../../../shared/notifications/notifications'

const { t } = useI18n()
const days = ref(30)
const registrationEnabled = ref(true)
const current = ref<LoginSettingsRevision | null>(null)
const loading = ref(true)
const saving = ref(false)
const error = useNotificationMessage('error')
const success = useNotificationMessage('success')
const validDays = computed(
  () => Number.isInteger(days.value) && days.value >= 1 && days.value <= 3650,
)

async function load() {
  loading.value = true
  try {
    const settings = await loginSettingsApi.get()
    current.value = settings
    days.value = settings.persistenceDays
    registrationEnabled.value = settings.registrationEnabled
  } catch (cause) {
    error.value = getApiErrorMessage(cause)
  } finally {
    loading.value = false
  }
}

async function save(reason: string) {
  if (!validDays.value || !current.value) return
  saving.value = true
  try {
    current.value = await loginSettingsApi.update(
      days.value,
      registrationEnabled.value,
      current.value.revisionNo,
      reason,
    )
    days.value = current.value.persistenceDays
    registrationEnabled.value = current.value.registrationEnabled
    success.value = t('adminLogin.saved')
  } catch (cause) {
    error.value = getApiErrorMessage(cause)
  } finally {
    saving.value = false
  }
}

onMounted(load)
</script>

<template>
  <section class="platform-settings-section login-settings">
    <h2>{{ t('adminLogin.title') }}</h2>
    <div class="setting-list">
      <div class="setting-row">
        <label for="login-persistence-days">{{ t('adminLogin.days') }}</label>
        <input
          id="login-persistence-days"
          v-model.number="days"
          class="days-input"
          type="number"
          min="1"
          max="3650"
          step="1"
          :aria-invalid="!validDays"
          :disabled="loading || saving"
        >
      </div>
      <p
        v-if="!validDays"
        class="field-error"
      >
        {{ t('adminLogin.invalidDays') }}
      </p>
      <label
        class="setting-row registration-toggle"
      >
        <span>{{ t('adminLogin.registrationEnabled') }}</span>
        <input
          v-model="registrationEnabled"
          type="checkbox"
          :disabled="loading || saving"
        >
        <span
          class="toggle-track"
          aria-hidden="true"
        >
          <span class="toggle-thumb" />
        </span>
      </label>
    </div>
    <div class="settings-actions">
      <ReasonAction
        :action-label="t('common.save')"
        :auto-reason="t('adminLogin.saveReason', { days })"
        :disabled="loading || saving || !current || !validDays"
        @run="save($event)"
      />
    </div>
  </section>
</template>

<style scoped>
.login-settings {
  display: grid;
  gap: 14px;
}
.login-settings h2 {
  margin: 0;
}
.setting-list {
  border: 1px solid var(--border);
  border-radius: 10px;
  overflow: hidden;
}
.setting-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 24px;
  min-height: 48px;
  padding: 8px 12px;
}
.setting-row + .setting-row,
.field-error + .setting-row {
  border-top: 1px solid var(--border);
}
.days-input {
  width: 88px;
  padding: 7px 9px;
  text-align: right;
}
.field-error {
  margin: -1px 0 0;
  padding: 6px 12px 8px;
  color: var(--danger, #dc2626);
  font-size: 0.82rem;
  border-top: 1px solid var(--border);
}
.registration-toggle {
  position: relative;
  cursor: pointer;
}
.registration-toggle input {
  position: absolute;
  width: 1px;
  height: 1px;
  opacity: 0;
}
.toggle-track {
  position: relative;
  flex: 0 0 38px;
  width: 38px;
  height: 22px;
  border: 1px solid var(--border);
  border-radius: 999px;
  background: var(--surface-raised);
  transition: 0.18s ease;
}
.toggle-thumb {
  position: absolute;
  top: 3px;
  left: 3px;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: var(--muted);
  transition: 0.18s ease;
}
.registration-toggle input:checked + .toggle-track {
  border-color: var(--primary);
  background: var(--primary);
}
.registration-toggle input:checked + .toggle-track .toggle-thumb {
  transform: translateX(16px);
  background: #fff;
}
.registration-toggle input:focus-visible + .toggle-track {
  outline: 2px solid var(--primary);
  outline-offset: 2px;
}
.registration-toggle input:disabled + .toggle-track {
  cursor: not-allowed;
  opacity: 0.55;
}
.settings-actions {
  display: flex;
  justify-content: flex-end;
}
</style>
