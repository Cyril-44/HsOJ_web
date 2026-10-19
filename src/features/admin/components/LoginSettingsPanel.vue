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
const current = ref<LoginSettingsRevision | null>(null)
const revisions = ref<LoginSettingsRevision[]>([])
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
    const [settings, history] = await Promise.all([
      loginSettingsApi.get(),
      loginSettingsApi.history(),
    ])
    current.value = settings
    days.value = settings.persistenceDays
    revisions.value = history.items
  } catch (cause) {
    error.value = getApiErrorMessage(cause)
  } finally {
    loading.value = false
  }
}

async function save(reason: string, revisionId?: string) {
  if (!revisionId && !validDays.value) return
  saving.value = true
  try {
    current.value = revisionId
      ? await loginSettingsApi.restore(revisionId, reason)
      : await loginSettingsApi.update(days.value, reason)
    days.value = current.value.persistenceDays
    revisions.value = (await loginSettingsApi.history()).items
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
  <section class="card stack-form">
    <h2>{{ t('adminLogin.title') }}</h2>
    <p class="muted">
      {{ t('adminLogin.hint') }}
    </p>
    <label>
      {{ t('adminLogin.days') }}
      <input
        v-model.number="days"
        type="number"
        min="1"
        max="3650"
        step="1"
        :disabled="loading || saving"
      >
    </label>
    <p
      v-if="!validDays"
      class="muted"
    >
      {{ t('adminLogin.invalidDays') }}
    </p>
    <div class="button-row">
      <ReasonAction
        :action-label="t('common.save')"
        :auto-reason="t('adminLogin.saveReason', { days })"
        :disabled="loading || saving || !current || !validDays"
        @run="save($event)"
      />
      <button
        class="secondary"
        type="button"
        :disabled="loading || saving"
        @click="load"
      >
        {{ t('common.retry') }}
      </button>
    </div>
    <details>
      <summary>{{ t('adminLogin.history') }}</summary>
      <div
        v-for="revision in revisions"
        :key="revision.id"
        class="login-history-row"
      >
        <div>
          <strong>{{
            t('adminLogin.revision', {
              revision: revision.revisionNo,
              days: revision.persistenceDays,
            })
          }}</strong>
          <p class="muted">
            {{ new Date(revision.createdAt).toLocaleString() }} ·
            {{ revision.reason }}
          </p>
        </div>
        <span v-if="revision.id === current?.id">{{
          t('adminLogin.current')
        }}</span>
        <ReasonAction
          v-else
          button-class="secondary"
          :action-label="t('adminLogin.restore')"
          :auto-reason="
            t('adminLogin.restoreReason', { revision: revision.revisionNo })
          "
          :disabled="loading || saving"
          @run="save($event, revision.id)"
        />
      </div>
    </details>
  </section>
</template>

<style scoped>
.login-history-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 12px 0;
  border-bottom: 1px solid var(--border-color);
}
</style>
