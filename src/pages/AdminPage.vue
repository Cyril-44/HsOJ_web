<script setup lang="ts">
import { useNotificationMessage } from '../shared/notifications/notifications'
import { useI18n } from 'vue-i18n'
import { onMounted, ref } from 'vue'
import { problemApi } from '../features/problem/api'
import type {
  ProblemBank,
  ProblemBankKind,
  ProblemType,
} from '../features/problem/types'
import { getApiErrorMessage } from '../shared/api/http'
import JsonEditorField from '../shared/components/JsonEditorField.vue'
import { platformApi } from '../shared/api/platform'
import { useAuthStore } from '../features/auth/stores/auth'
import AdminTabs from '../features/admin/components/AdminTabs.vue'

const { t } = useI18n()
const auth = useAuthStore()
const banks = ref<ProblemBank[]>([])
const types = ref<ProblemType[]>([])
const workspaces = ref<unknown>(null)
const locales = ref<unknown>(null)
const slug = ref('')
const displayName = ref('')
const kind = ref<ProblemBankKind>('local')
const adapter = ref('')
const endpoint = ref('')
const isEnabled = ref(true)
const configJson = ref('{}')
const isLoading = ref(true)
const isacting = ref(false)
const errorMessage = useNotificationMessage('error')
const actionMessage = useNotificationMessage('success')

function parseConfig(): Record<string, unknown> {
  const parsed = JSON.parse(configJson.value || '{}') as unknown
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
    throw new Error(t('adminBank.configMustBeObject'))
  return parsed as Record<string, unknown>
}

async function createBank() {
  if (!slug.value.trim() || !displayName.value.trim()) {
    errorMessage.value = t('adminBank.slugRequired')
    return
  }
  isacting.value = true
  actionMessage.value = ''
  errorMessage.value = ''
  try {
    const config = parseConfig()
    await problemApi.createBank({
      slug: slug.value.trim(),
      displayName: displayName.value.trim(),
      kind: kind.value,
      adapter: adapter.value || undefined,
      endpoint: endpoint.value || undefined,
      isEnabled: isEnabled.value,
      config,
    })
    banks.value = (await problemApi.banks()).items
    actionMessage.value = t('adminBank.created')
  } catch (error) {
    errorMessage.value =
      error instanceof Error && !(error instanceof SyntaxError)
        ? error.message
        : getApiErrorMessage(error)
  } finally {
    isacting.value = false
  }
}

async function load() {
  isLoading.value = true
  errorMessage.value = ''
  try {
    const [bankResult, typeResult, workspaceResult, localeResult] =
      await Promise.all([
        problemApi.banks(),
        problemApi.types(),
        platformApi.workspaces(),
        platformApi.locales(),
      ])
    banks.value = bankResult.items
    types.value = typeResult.items
    workspaces.value = workspaceResult
    locales.value = localeResult
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    isLoading.value = false
  }
}

onMounted(load)
</script>

<template>
  <section class="page">
    <div class="page-heading">
      <div>
        <p class="eyebrow">
          {{
            $t('adminBank.currentRole', { role: auth.user?.role ?? 'unknown' })
          }}
        </p>
        <h1>{{ $t('nav.admin') }}</h1>
      </div>
      <button
        class="secondary"
        type="button"
        @click="load"
      >
        {{ $t('common.retry') }}
      </button>
    </div>

    <AdminTabs />

    <div
      v-if="isLoading"
      class="card status-card"
    >
      {{ $t('common.loading') }}
    </div>

    <template v-else>
      <div class="two-column">
        <form
          class="card form-grid"
          @submit.prevent="createBank"
        >
          <h2 class="span-2">
            {{ $t('adminBank.createTitle') }}
          </h2>
          <label>{{ $t('adminBank.col.slug')
          }}<input
            v-model="slug"
            required
            pattern="[a-z0-9][a-z0-9_-]+"
            minlength="2"
            maxlength="128"
          ></label>
          <label>{{ $t('adminBank.displayName')
          }}<input
            v-model="displayName"
            required
            maxlength="128"
          ></label>
          <label>
            {{ $t('adminBank.kind') }}
            <select v-model="kind">
              <option value="local">local</option>
              <option value="remote">remote</option>
            </select>
          </label>
          <label>{{ $t('adminBank.adapter')
          }}<input
            v-model="adapter"
            placeholder="local"
          ></label>
          <label class="span-2">Endpoint<input
            v-model="endpoint"
            type="url"
          ></label>
          <label class="checkbox-label span-2"><input
            v-model="isEnabled"
            type="checkbox"
          >{{
            $t('adminBank.enabled')
          }}</label>
          <div class="span-2 editor-field">
            <div class="field-label">
              {{ $t('adminBank.configJson') }}
            </div>
            <JsonEditorField
              v-model="configJson"
              height="260px"
            />
          </div>
          <button
            class="primary"
            type="submit"
            :disabled="isacting"
          >
            {{ $t('common.create') }}
          </button>
        </form>

        <div class="stack-form">
          <div class="card data-table">
            <h2>{{ $t('adminBank.banksTitle') }}</h2>
            <div class="data-row data-head bank-grid">
              <span>{{ $t('adminBank.col.name') }}</span><span>{{ $t('adminBank.col.slug') }}</span><span>{{ $t('adminBank.col.kind') }}</span><span>{{ $t('adminBank.col.status') }}</span>
            </div>
            <div
              v-for="bank in banks"
              :key="bank.id"
              class="data-row bank-grid"
            >
              <span>{{ bank.displayName }}</span><span class="mono">{{ bank.slug }}</span>
              <span>{{ bank.kind }}</span><span>{{ bank.isEnabled ? 'enabled' : 'disabled' }}</span>
            </div>
          </div>
          <div class="card data-table">
            <h2>{{ $t('adminBank.typesTitle') }}</h2>
            <div class="data-row data-head bank-grid">
              <span>{{ $t('adminBank.col.name') }}</span><span>Code</span><span>{{ $t('adminBank.executor') }}</span><span>{{ $t('adminBank.col.status') }}</span>
            </div>
            <div
              v-for="type in types"
              :key="type.code"
              class="data-row bank-grid"
            >
              <span>{{ type.displayName }}</span><span class="mono">{{ type.code }}</span>
              <span>{{ type.executorKind }}</span><span>{{ type.isEnabled ? 'enabled' : 'disabled' }}</span>
            </div>
          </div>
        </div>
      </div>

      <div class="two-column">
        <div class="card">
          <h2>{{ $t('adminBank.workspaces') }}</h2>
          <pre class="mono raw-json">{{
            JSON.stringify(workspaces, null, 2)
          }}</pre>
        </div>
        <div class="card">
          <h2>{{ $t('adminBank.serverLocales') }}</h2>
          <pre class="mono raw-json">{{
            JSON.stringify(locales, null, 2)
          }}</pre>
        </div>
      </div>
    </template>
  </section>
</template>
