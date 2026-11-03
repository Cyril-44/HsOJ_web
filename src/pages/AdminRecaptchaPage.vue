<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useAuthStore } from '../features/auth/stores/auth'
import { recaptchaAdminApi } from '../features/admin/api'
import AdminTabs from '../features/admin/components/AdminTabs.vue'
import ReasonAction from '../shared/components/ReasonAction.vue'
import { getApiErrorMessage } from '../shared/api/http'
import {
  setRecaptchaSettings,
  type RecaptchaRevision,
  type RecaptchaSettings,
} from '../shared/domain/recaptcha-settings'
import { useNotificationMessage } from '../shared/notifications/notifications'
import { useUserNames } from '../shared/user-names/useUserNames'

const { t } = useI18n()
const auth = useAuthStore()
const allowed = computed(() => auth.user?.role === 'admin')
const settings = ref<RecaptchaSettings>()
const enabled = ref<Record<string, boolean>>({})
const history = ref<RecaptchaRevision[]>([])
const loading = ref(false)
const saving = ref(false)
const error = useNotificationMessage('error')
const success = useNotificationMessage('success')
const { resolve: resolveUserName } = useUserNames()
const dirty = computed(() =>
  settings.value?.catalog.some(
    (o) => enabled.value[o.id] !== settings.value?.revision.enabled[o.id],
  ),
)
function operations(group: string) {
  return settings.value?.catalog.filter((o) => o.group === group) ?? []
}
function groupSelected(group: string) {
  return operations(group).every((o) => enabled.value[o.id])
}
function groupPartial(group: string) {
  return (
    !groupSelected(group) && operations(group).some((o) => enabled.value[o.id])
  )
}
function toggleGroup(group: string, on: boolean) {
  for (const o of operations(group)) enabled.value[o.id] = on
}
function defaults() {
  for (const o of settings.value?.catalog ?? [])
    enabled.value[o.id] = o.defaultEnabled
}
async function load() {
  if (loading.value || saving.value || !allowed.value) return
  loading.value = true
  try {
    const [value, revisions] = await Promise.all([
      recaptchaAdminApi.get(),
      recaptchaAdminApi.history(),
    ])
    settings.value = value
    enabled.value = { ...value.revision.enabled }
    history.value = revisions.items
    setRecaptchaSettings(value)
  } catch (cause) {
    error.value = getApiErrorMessage(cause)
  } finally {
    loading.value = false
  }
}
async function save(reason: string, id?: string) {
  if (saving.value || !settings.value) return
  saving.value = true
  try {
    const base = settings.value.revision.revisionNo
    const revision = id
      ? await recaptchaAdminApi.restore(id, base, reason)
      : await recaptchaAdminApi.update({ ...enabled.value }, base, reason)
    settings.value = { ...settings.value, revision }
    enabled.value = { ...revision.enabled }
    setRecaptchaSettings(settings.value)
    // Preserve the successful revision even if a subsequent history read fails.
    history.value = [revision, ...history.value]
    success.value = t('adminRecaptcha.saved')
    history.value = (await recaptchaAdminApi.history()).items
  } catch (cause) {
    error.value = getApiErrorMessage(cause)
  } finally {
    saving.value = false
  }
}
watch(
  allowed,
  (value) => {
    if (value) void load()
  },
  { immediate: true },
)
</script>

<template>
  <section class="page">
    <div class="page-heading">
      <div>
        <p class="eyebrow">
          {{ $t('nav.admin') }}
        </p>
        <h1>{{ $t('adminRecaptcha.title') }}</h1>
      </div>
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
    <AdminTabs />
    <div
      v-if="!allowed"
      class="card status-card"
    >
      {{ $t('adminLogs.adminOnly') }}
    </div>
    <div
      v-else-if="loading"
      class="card status-card"
    >
      {{ $t('common.loading') }}
    </div>
    <section
      v-else-if="settings"
      class="card stack-form"
    >
      <p class="muted">
        {{ $t('adminRecaptcha.hint') }}
      </p>
      <p
        v-if="!settings.deploymentEnabled"
        role="status"
      >
        {{ $t('adminRecaptcha.deploymentDisabled') }}
      </p>
      <div class="captcha-groups">
        <fieldset
          v-for="group in settings.groups"
          :key="group"
          :disabled="saving"
          class="captcha-group"
        >
          <legend>
            <label class="checkbox-label">
              <input
                type="checkbox"
                :checked="groupSelected(group)"
                :indeterminate="groupPartial(group)"
                @change="
                  toggleGroup(
                    group,
                    ($event.target as HTMLInputElement).checked,
                  )
                "
              >
              {{ $t(`adminRecaptcha.groups.${group}`) }}
            </label>
          </legend>
          <label
            v-for="op in operations(group)"
            :key="op.id"
            class="checkbox-label captcha-operation"
            :title="`${op.methods.join(', ')} ${op.pattern}`"
          >
            <input
              v-model="enabled[op.id]"
              type="checkbox"
            >
            <span>{{ $t(`adminRecaptcha.operations.${op.id}`)
            }}<small class="muted mono">{{ op.id }} · V{{ op.version }}</small></span>
          </label>
        </fieldset>
      </div>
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
          @click="defaults"
        >
          {{ $t('adminRecaptcha.defaults') }}
        </button>
      </div>
      <details>
        <summary>{{ $t('adminRecaptcha.history') }}</summary>
        <div
          v-for="revision in history"
          :key="revision.id"
          class="captcha-revision"
        >
          <div>
            <strong>#{{ revision.revisionNo }}</strong> ·
            {{ new Date(revision.createdAt).toLocaleString() }} ·
            {{ revision.changedBy === '00000000-0000-0000-0000-000000000000'
              ? $t('adminRecaptcha.system')
              : resolveUserName(revision.changedBy) ?? revision.changedBy.slice(0, 8) }}
            <p class="muted">
              {{ revision.reason }}
            </p>
            <details>
              <summary>{{ $t('adminRecaptcha.selection') }}</summary>
              <code>{{
                Object.entries(revision.enabled)
                  .filter(([, on]) => on)
                  .map(([id]) => id)
                  .join(', ') || '—'
              }}</code>
            </details>
          </div>
          <span v-if="revision.id === settings.revision.id">{{
            $t('adminRecaptcha.current')
          }}</span>
          <ReasonAction
            v-else
            button-class="secondary small-button"
            :action-label="$t('adminRecaptcha.restore')"
            :auto-reason="
              $t('adminRecaptcha.restoreReason', {
                revision: revision.revisionNo,
              })
            "
            :disabled="saving"
            @run="save($event, revision.id)"
          />
        </div>
      </details>
    </section>
  </section>
</template>

<style scoped>
.captcha-groups {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr));
  gap: 16px;
}
.captcha-group {
  min-width: 0;
  margin: 0;
  padding: 12px 14px;
  border: 1px solid var(--border);
  border-radius: 8px;
}
.captcha-group legend {
  padding: 0 5px;
  font-weight: 700;
}
.captcha-operation {
  padding: 6px 0;
  align-items: flex-start;
  gap: 8px;
}
.captcha-operation > span {
  min-width: 0;
  overflow-wrap: anywhere;
}
.captcha-operation input {
  margin-top: 4px;
}
.captcha-operation small {
  display: block;
  font-size: 0.7rem;
  overflow-wrap: anywhere;
}
.captcha-revision {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  padding: 12px 0;
  border-bottom: 1px solid var(--border);
}
.captcha-revision > span { flex-shrink: 0; white-space: nowrap; }
.captcha-revision > div {
  min-width: 0;
  overflow-wrap: anywhere;
}
</style>
