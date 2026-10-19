<script setup lang="ts">
import { useNotificationMessage } from '../shared/notifications/notifications'
import { useI18n } from 'vue-i18n'
import { onMounted, ref } from 'vue'
import { problemApi } from '../features/problem/api'
import type {
  ProblemBank,
  ProblemType,
} from '../features/problem/types'
import { getApiErrorMessage } from '../shared/api/http'
import { useAuthStore } from '../features/auth/stores/auth'
import AdminTabs from '../features/admin/components/AdminTabs.vue'
import LoginSettingsPanel from '../features/admin/components/LoginSettingsPanel.vue'
import { llmAdminApi } from '../features/admin/api'
import type { LLMConfig } from '../features/admin/types'

const { t } = useI18n()
const auth = useAuthStore()
const banks = ref<ProblemBank[]>([])
const types = ref<ProblemType[]>([])
const isLoading = ref(true)
const errorMessage = useNotificationMessage('error')

/** LLM 翻译服务配置（脱敏回显；保存四项全填）。 */
const llm = ref<LLMConfig>({ provider: '', baseUrl: '', model: '', apiKey: '' })
const llmSaving = ref(false)
const llmError = useNotificationMessage('error')
const llmOk = useNotificationMessage('success')

async function loadLlm() {
  try {
    llm.value = await llmAdminApi.get()
  } catch (error: unknown) {
    // 非管理员/未上线时静默：卡片仍显示，保存时会得到明确的 403。
    llmError.value = getApiErrorMessage(error)
  }
}

async function saveLlm() {
  const codex = llm.value.provider.trim() === 'codex'
  if (
    !llm.value.provider.trim() ||
    (!codex && (!llm.value.baseUrl.trim() || !llm.value.apiKey.trim())) ||
    (codex && !llm.value.model.trim())
  ) {
    llmError.value = t('adminLlm.required')
    return
  }
  llmSaving.value = true
  llmError.value = ''
  try {
    llm.value = await llmAdminApi.put({
      provider: llm.value.provider.trim(),
      baseUrl: llm.value.baseUrl.trim(),
      model: llm.value.model.trim(),
      apiKey: llm.value.apiKey.trim(),
    })
    llmOk.value = t('adminLlm.saved')
  } catch (error: unknown) {
    llmError.value = getApiErrorMessage(error)
  } finally {
    llmSaving.value = false
  }
}

async function load() {
  isLoading.value = true
  errorMessage.value = ''
  try {
    const [bankResult, typeResult] = await Promise.all([
      problemApi.banks(),
      problemApi.types(),
    ])
    void loadLlm()
    banks.value = bankResult.items
    types.value = typeResult.items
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

    <LoginSettingsPanel v-if="auth.user?.role === 'admin'" />

    <div
      v-if="isLoading"
      class="card status-card"
    >
      {{ $t('common.loading') }}
    </div>

    <template v-else>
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

      <!-- LLM 翻译服务（平台管理员；apiKey 保存后回显脱敏值） -->
      <form
        class="card stack-form admin-llm"
        @submit.prevent="saveLlm"
      >
        <h2>{{ $t('adminLlm.title') }}</h2>
        <p class="muted">
          {{ $t('adminLlm.hint') }}
        </p>
        <div class="admin-llm-grid">
          <label>
            {{ $t('adminLlm.provider') }}
            <select v-model="llm.provider">
              <option value="codex">codex（本地 CLI）</option>
              <option value="openai-compatible">openai-compatible（HTTP）</option>
            </select>
          </label>
          <label v-if="llm.provider !== 'codex'">
            {{ $t('adminLlm.baseUrl') }}
            <input
              v-model="llm.baseUrl"
              type="text"
              maxlength="512"
              placeholder="https://api.openai.com/v1"
            >
          </label>
          <label>
            {{ $t('adminLlm.model') }}
            <input
              v-model="llm.model"
              type="text"
              maxlength="128"
              :placeholder="llm.provider === 'codex' ? 'gpt-6-luna' : ''"
            >
          </label>
          <label v-if="llm.provider !== 'codex'">
            {{ $t('adminLlm.apiKey') }}
            <input
              v-model="llm.apiKey"
              type="password"
              maxlength="256"
              autocomplete="off"
            >
          </label>
        </div>
        <p
          v-if="llm.provider === 'codex'"
          class="muted"
        >
          {{ $t('adminLlm.codexHint') }}
        </p>
        <div class="button-row">
          <button
            class="primary"
            type="submit"
            :disabled="llmSaving"
          >
            {{ llmSaving ? $t('common.loading') : $t('common.save') }}
          </button>
        </div>
      </form>
    </template>
  </section>
</template>

<style scoped>
.admin-llm-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 12px;
}
.admin-llm-grid label {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 14px;
}
</style>
