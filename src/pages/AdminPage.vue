<script setup lang="ts">
import { useNotificationMessage } from '../shared/notifications/notifications'
import { useI18n } from 'vue-i18n'
import { onMounted, ref, watch } from 'vue'
import { getApiErrorMessage } from '../shared/api/http'
import { useAuthStore } from '../features/auth/stores/auth'
import AdminTabs from '../features/admin/components/AdminTabs.vue'
import LoginSettingsPanel from '../features/admin/components/LoginSettingsPanel.vue'
import { llmAdminApi } from '../features/admin/api'
import type { LLMConfig } from '../features/admin/types'

const { t } = useI18n()
const auth = useAuthStore()
/** LLM 翻译服务配置（脱敏回显）。 */
const llm = ref<LLMConfig>({ provider: '', baseUrl: '', model: '', apiKey: '' })
function fillCodexModel() {
  if (llm.value.provider === 'codex' && !llm.value.model.trim())
    llm.value.model = 'gpt-6-luna'
}
watch(() => llm.value.provider, fillCodexModel)
const llmSaving = ref(false)
const llmError = useNotificationMessage('error')
const llmOk = useNotificationMessage('success')

async function loadLlm() {
  try {
    llm.value = await llmAdminApi.get()
    fillCodexModel()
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
    !llm.value.model.trim()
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

onMounted(loadLlm)
</script>

<template>
  <section class="page">
    <div class="page-heading">
      <h1>{{ $t('nav.admin') }}</h1>
    </div>

    <AdminTabs />

    <div class="card platform-settings">
      <LoginSettingsPanel v-if="auth.user?.role === 'admin'" />

      <!-- LLM 翻译服务（平台管理员；apiKey 保存后回显脱敏值） -->
      <form
        class="platform-settings-section admin-llm"
        @submit.prevent="saveLlm"
      >
        <h2>{{ $t('adminLlm.title') }}</h2>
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
              required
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
        <div class="settings-actions">
          <button
            class="primary"
            type="submit"
            :disabled="llmSaving"
          >
            {{ llmSaving ? $t('common.loading') : $t('common.save') }}
          </button>
        </div>
      </form>
    </div>
  </section>
</template>

<style scoped>
.page-heading h1 {
  margin-bottom: 0;
}
.platform-settings {
  padding: 0;
  overflow: hidden;
}
:deep(.platform-settings-section) {
  padding: 20px 22px;
}
:deep(.platform-settings-section + .platform-settings-section) {
  border-top: 1px solid var(--border);
}
.admin-llm {
  display: grid;
  gap: 14px;
}
.admin-llm h2 {
  margin: 0;
}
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
.settings-actions {
  display: flex;
  justify-content: flex-end;
}
@media (max-width: 640px) {
  :deep(.platform-settings-section) {
    padding: 16px;
  }
  .admin-llm-grid {
    grid-template-columns: 1fr;
  }
}
</style>
