<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useAuthStore } from '../features/auth/stores/auth'
import { ADMIN_CAPABILITIES, hasAdminCapability } from '../features/admin/capabilities'
import { problemApi } from '../features/problem/api'
import type { ProblemBank } from '../features/problem/types'
import ReasonAction from '../shared/components/ReasonAction.vue'
import { getApiErrorMessage } from '../shared/api/http'

const { t } = useI18n()
const auth = useAuthStore()
const allowed = computed(() => hasAdminCapability(auth.user, ADMIN_CAPABILITIES.problemBanks))
const banks = ref<ProblemBank[]>([])
const loading = ref(false)
const busy = ref(false)
const error = ref('')
const notice = ref('')
const creating = ref(false)
const editing = ref<string | null>(null)
const slug = ref('')
const name = ref('')
const draftName = ref('')
const formError = ref('')
let requestNo = 0

async function load() {
  if (!allowed.value || loading.value || busy.value) return
  const current = ++requestNo
  loading.value = true
  error.value = ''
  try {
    const result = await problemApi.banks()
    if (current === requestNo) banks.value = result.items
  } catch (cause) {
    if (current === requestNo) error.value = getApiErrorMessage(cause)
  } finally {
    if (current === requestNo) loading.value = false
  }
}
function validName(value: string) {
  const normalized = value.trim()
  if (!normalized) return t('adminBanks.nameRequired')
  if (normalized.length > 128) return t('adminBanks.nameTooLong')
  return ''
}
function sortedBanks(items: ProblemBank[]) {
  return [...items].sort(
    (a, b) =>
      Number(b.isPrimary) - Number(a.isPrimary) || a.slug.localeCompare(b.slug),
  )
}
function startCreate() {
  creating.value = true
  editing.value = null
  slug.value = ''
  name.value = ''
  formError.value = ''
}
function startEdit(bank: ProblemBank) {
  creating.value = false
  editing.value = bank.id
  draftName.value = bank.displayName
  formError.value = ''
}
function cancelForm() {
  creating.value = false
  editing.value = null
  formError.value = ''
}
async function create(reason: string) {
  if (!allowed.value || busy.value) return
  formError.value = validName(name.value)
  if (formError.value) return
  const cleanSlug = slug.value.trim().toLowerCase()
  if (!/^[a-z0-9][a-z0-9_-]{1,127}$/.test(cleanSlug)) {
    formError.value = t('adminBanks.slugInvalid')
    return
  }
  busy.value = true
  notice.value = ''
  try {
    const bank = await problemApi.createBank({
      slug: cleanSlug,
      displayName: name.value.trim(),
      kind: 'local',
      adapter: 'builtin',
      isEnabled: true,
      reason,
    })
    banks.value = sortedBanks([...banks.value, bank])
    cancelForm()
    notice.value = t('adminBanks.created')
  } catch (cause) {
    formError.value = getApiErrorMessage(cause)
  } finally {
    busy.value = false
  }
}
async function update(
  bank: ProblemBank,
  payload: { displayName?: string; isEnabled?: boolean },
  reason: string,
) {
  if (!allowed.value || busy.value) return
  if (payload.displayName !== undefined) {
    const validation = validName(draftName.value)
    if (validation) {
      formError.value = validation
      return
    }
    payload.displayName = draftName.value.trim()
    if (payload.displayName === bank.displayName) {
      editing.value = null
      formError.value = ''
      return
    }
  }
  busy.value = true
  formError.value = ''
  notice.value = ''
  try {
    const changed = await problemApi.updateBank(bank.id, { ...payload, reason })
    banks.value = sortedBanks(
      banks.value.map((item) => (item.id === changed.id ? changed : item)),
    )
    editing.value = null
    notice.value = t('adminBanks.updated')
  } catch (cause) {
    formError.value = getApiErrorMessage(cause)
  } finally {
    busy.value = false
  }
}
watch(
  allowed,
  (value) => {
    if (value) void load()
    else {
      ++requestNo
      banks.value = []
    }
  },
  { immediate: true },
)
</script>

<template>
  <section class="banks" :aria-label="$t('adminBanks.title')">
    <div v-if="!allowed" class="message">{{ $t('adminBanks.adminOnly') }}</div>
    <template v-else>
      <div class="toolbar">
        <button
          v-if="!creating"
          type="button"
          class="primary small-button"
          :disabled="busy"
          @click="startCreate"
        >
          {{ $t('adminBanks.add') }}
        </button>
        <button
          type="button"
          class="secondary small-button"
          :disabled="loading || busy"
          @click="load"
        >
          {{ $t('common.retry') }}
        </button>
      </div>
      <p v-if="error" class="message error" role="alert">{{ error }}</p>
      <p v-if="notice" class="message" role="status">{{ notice }}</p>
      <p v-if="formError" class="message error" role="alert">{{ formError }}</p>
      <form v-if="creating" class="create-row" @submit.prevent>
        <label
          >{{ $t('adminBanks.slug')
          }}<input v-model="slug" maxlength="128" autocomplete="off"
        /></label>
        <label
          >{{ $t('adminBanks.name')
          }}<input v-model="name" maxlength="128" autocomplete="off"
        /></label>
        <ReasonAction
          button-class="primary small-button"
          :action-label="$t('adminBanks.create')"
          :auto-reason="$t('adminBanks.createReason')"
          :disabled="busy"
          @run="create"
        />
        <button
          type="button"
          class="secondary small-button"
          :disabled="busy"
          @click="cancelForm"
        >
          {{ $t('common.cancel') }}
        </button>
      </form>
      <template v-if="loading && !banks.length" />
      <div v-else-if="banks.length" class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>{{ $t('adminBanks.name') }}</th>
              <th>{{ $t('adminBanks.slug') }}</th>
              <th>{{ $t('adminBanks.status') }}</th>
              <th>{{ $t('adminBanks.actions') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="bank in banks" :key="bank.id">
              <td>
                <template v-if="editing === bank.id"
                  ><input
                    v-model="draftName"
                    maxlength="128"
                    :aria-label="$t('adminBanks.name')"
                  />
                  <div class="inline-actions">
                    <ReasonAction
                      class="reason-action"
                      button-class="primary small-button"
                      :action-label="$t('common.save')"
                      :auto-reason="$t('adminBanks.renameReason')"
                      :disabled="busy || draftName.trim() === bank.displayName"
                      @run="update(bank, { displayName: draftName }, $event)"
                    /><button
                      type="button"
                      class="secondary small-button"
                      @click="editing = null"
                    >
                      {{ $t('common.cancel') }}
                    </button>
                  </div></template
                >
                <span v-else>{{ bank.displayName }}</span>
              </td>
              <td>
                <code>{{ bank.slug }}</code>
              </td>
              <td>
                <span v-if="bank.isPrimary" class="badge">{{
                  $t('adminBanks.default')
                }}</span>
                <span :class="bank.isEnabled ? 'enabled' : 'disabled'">{{
                  bank.isEnabled
                    ? $t('adminBanks.enabled')
                    : $t('adminBanks.disabled')
                }}</span>
              </td>
              <td>
                <div v-if="editing !== bank.id" class="inline-actions">
                  <button
                    type="button"
                    class="secondary small-button"
                    :disabled="busy"
                    @click="startEdit(bank)"
                  >
                    {{ $t('adminBanks.rename') }}</button
                  ><ReasonAction
                    v-if="!bank.isPrimary"
                    :button-class="
                      bank.isEnabled
                        ? 'danger small-button'
                        : 'secondary small-button'
                    "
                    :action-label="
                      bank.isEnabled
                        ? $t('adminBanks.disable')
                        : $t('adminBanks.enable')
                    "
                    :auto-reason="
                      bank.isEnabled
                        ? $t('adminBanks.disableReason')
                        : $t('adminBanks.enableReason')
                    "
                    :disabled="busy"
                    @run="update(bank, { isEnabled: !bank.isEnabled }, $event)"
                  />
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-else-if="!error" class="message">{{ $t('adminBanks.empty') }}</p>
    </template>
  </section>
</template>

<style scoped>
.banks {
  min-width: 0;
}
.toolbar,
.create-row,
.inline-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}
.toolbar {
  justify-content: flex-end;
  margin-bottom: 10px;
}
.create-row {
  flex-wrap: wrap;
  padding: 10px 0;
}
.create-row label {
  display: grid;
  gap: 3px;
  font-size: 0.85rem;
}
.create-row input,
td input {
  min-width: 0;
  width: 100%;
  padding: 6px 8px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--surface);
  color: inherit;
}
.table-wrap {
  width: 100%;
  overflow-x: auto;
}
table {
  width: 100%;
  border-collapse: collapse;
}
th,
td {
  padding: 8px;
  text-align: left;
  border-bottom: 1px solid var(--border);
}
td:first-child {
  min-width: 150px;
}
td:last-child {
  white-space: nowrap;
}
code {
  overflow-wrap: anywhere;
}
.badge {
  padding: 2px 6px;
  border-radius: 999px;
  background: var(--surface-muted, #8882);
  font-size: 0.8rem;
}
.enabled {
  color: var(--success, #26834a);
}
.disabled,
.error {
  color: var(--danger, #b42318);
}
.message {
  margin: 8px 0;
}
.reason-action {
  display: inline-flex;
}
@media (max-width: 600px) {
  th,
  td {
    padding: 7px 5px;
  }
  .inline-actions {
    flex-wrap: wrap;
  }
}
</style>
