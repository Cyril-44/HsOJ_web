<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useAuthStore } from '../features/auth/stores/auth'
import { fileImportDomainsAdminApi } from '../features/admin/api'
import type { FileImportDomainsRevision } from '../features/admin/types'
import ReasonAction from '../shared/components/ReasonAction.vue'
import { getApiErrorMessage } from '../shared/api/http'

const { t } = useI18n()
const auth = useAuthStore()
const allowed = computed(() => auth.user?.role === 'admin')
const current = ref<FileImportDomainsRevision>()
const domainsText = ref('')
const revisions = ref<FileImportDomainsRevision[]>([])
const nextBefore = ref<number>()
const loading = ref(false)
const saving = ref(false)
const historyLoading = ref(false)
const historyOpen = ref(false)
const error = ref('')
const success = ref('')
const domains = computed(() =>
  domainsText.value
    .split(/\r?\n/)
    .map((v) => v.trim())
    .filter(Boolean),
)
const dirty = computed(
  () =>
    !!current.value &&
    JSON.stringify(domains.value) !== JSON.stringify(current.value.domains),
)
const syntaxValid = computed(
  () =>
    domains.value.length <= 128 &&
    domains.value.every((domain) => {
      const bare = domain.endsWith('.') ? domain.slice(0, -1) : domain
      return (
        bare.length <= 253 &&
        /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(
          bare,
        )
      )
    }),
)
function setCurrent(value: FileImportDomainsRevision, overwrite: boolean) {
  current.value = value
  if (overwrite) domainsText.value = value.domains.join('\n')
}
async function load() {
  if (!allowed.value || loading.value || saving.value) return
  loading.value = true
  error.value = ''
  try {
    setCurrent(await fileImportDomainsAdminApi.get(), true)
  } catch (cause) {
    error.value = getApiErrorMessage(cause)
  } finally {
    loading.value = false
  }
}
function conflict(cause: unknown) {
  const candidate = cause as {
    code?: string
    response?: { data?: { error?: { code?: string }; code?: string } }
  }
  return (
    candidate?.code === 'history_conflict' ||
    candidate?.response?.data?.code === 'history_conflict' ||
    candidate?.response?.data?.error?.code === 'history_conflict'
  )
}
async function save(why: string) {
  if (!current.value || saving.value || !dirty.value || !syntaxValid.value)
    return
  saving.value = true
  error.value = ''
  success.value = ''
  try {
    const value = await fileImportDomainsAdminApi.update(
      domains.value,
      current.value.revisionNo,
      why,
    )
    setCurrent(value, true)
    success.value = t('adminImportDomains.saved')
    revisions.value = []
    nextBefore.value = undefined
    if (historyOpen.value) await loadHistory(true)
  } catch (cause) {
    error.value = conflict(cause)
      ? t('adminImportDomains.conflict')
      : getApiErrorMessage(cause)
  } finally {
    saving.value = false
  }
}
async function loadHistory(reset = false) {
  if (!allowed.value || historyLoading.value) return
  historyLoading.value = true
  try {
    const page = await fileImportDomainsAdminApi.revisions(
      reset ? undefined : nextBefore.value,
    )
    revisions.value = reset ? page.items : [...revisions.value, ...page.items]
    nextBefore.value = page.nextBefore
  } catch (cause) {
    error.value = getApiErrorMessage(cause)
  } finally {
    historyLoading.value = false
  }
}
async function restore(revision: FileImportDomainsRevision, why: string) {
  if (!current.value || saving.value) return
  saving.value = true
  error.value = ''
  success.value = ''
  try {
    const value = await fileImportDomainsAdminApi.restore(
      revision.revisionNo,
      current.value.revisionNo,
      why,
    )
    // A restore changes the server baseline but deliberately preserves a dirty editor.
    setCurrent(value, !dirty.value)
    success.value = t('adminImportDomains.restored')
    await loadHistory(true)
  } catch (cause) {
    error.value = conflict(cause)
      ? t('adminImportDomains.conflict')
      : getApiErrorMessage(cause)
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
    <div
      v-if="!allowed"
      class="card status-card"
    >
      {{ $t('adminLogs.adminOnly') }}
    </div>
    <div
      v-else
      class="stack-form"
    >
      <p class="muted">
        {{ $t('adminImportDomains.help') }}
      </p>
      <p
        v-if="error"
        class="status-card error"
        role="alert"
      >
        {{ error }}
      </p>
      <p
        v-if="success"
        class="status-card success"
        role="status"
      >
        {{ success }}
      </p>
      <div
        v-if="loading"
        class="card status-card"
      >
        {{ $t('common.loading') }}
      </div>
      <section
        v-else-if="current"
        class="card stack-form"
      >
        <label>{{ $t('adminImportDomains.domains') }}
          <textarea
            v-model="domainsText"
            rows="8"
            :disabled="saving"
            spellcheck="false"
          />
        </label>
        <p class="muted">
          {{ $t('adminImportDomains.revision', { n: current.revisionNo }) }}
          <span v-if="dirty">· {{ $t('adminImportDomains.dirty') }}</span>
        </p>
        <p
          v-if="!syntaxValid"
          class="error"
          role="alert"
        >
          {{ $t('adminImportDomains.invalid') }}
        </p>
        <div class="admin-toolbar">
          <button
            class="secondary"
            type="button"
            :disabled="loading || saving"
            @click="load"
          >
            {{ $t('adminImportDomains.reload') }}
          </button>
          <ReasonAction
            :action-label="$t('common.save')"
            :auto-reason="$t('adminImportDomains.saveReason')"
            button-class="primary"
            :disabled="saving || !dirty || !syntaxValid"
            @run="save"
          />
        </div>
        <details
          :open="historyOpen"
          @toggle="
            (e) => {
              historyOpen = (e.target as HTMLDetailsElement).open
              if (historyOpen && !revisions.length) void loadHistory(true)
            }
          "
        >
          <summary>{{ $t('adminImportDomains.history') }}</summary>
          <div
            v-for="entry in revisions"
            :key="entry.revisionNo"
            class="card import-domain-revision"
          >
            <div>
              <strong>{{
                $t('adminImportDomains.revision', { n: entry.revisionNo })
              }}</strong>
              · {{ new Date(entry.createdAt).toLocaleString() }}
            </div>
            <p>
              {{ entry.domains.join(', ') || $t('adminImportDomains.empty') }}
            </p>
            <p class="muted">
              {{ entry.changedBy }} · {{ entry.reason }}
            </p>
            <ReasonAction
              :action-label="$t('adminImportDomains.restore')"
              :auto-reason="
                $t('adminImportDomains.restoreReason', { n: entry.revisionNo })
              "
              :disabled="saving"
              @run="restore(entry, $event)"
            />
          </div>
          <button
            v-if="nextBefore"
            class="secondary"
            type="button"
            :disabled="historyLoading"
            @click="loadHistory()"
          >
            {{ historyLoading ? $t('common.loading') : $t('common.loadMore') }}
          </button>
        </details>
      </section>
    </div>
  </section>
</template>

<style scoped>
.import-domain-revision {
  margin-block: 0.75rem;
}
.import-domain-revision p {
  overflow-wrap: anywhere;
}
textarea {
  width: 100%;
  font-family: var(--font-mono, monospace);
}
</style>
