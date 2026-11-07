<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { useNotificationMessage } from '../shared/notifications/notifications'
import { getApiErrorMessage } from '../shared/api/http'
import { useDomain } from '../shared/domain/useDomain'
import PermissionGuard from '../shared/components/PermissionGuard.vue'
const router = useRouter()
const { t: i18nT } = useI18n()
const { apiDomainId, domainPath } = useDomain()
const isCreating = ref(false)
const createError = useNotificationMessage('error')
import { discussionApi } from '../features/discussion/api'
import MarkdownEditor from '../shared/components/MarkdownEditor.vue'
const newTitle = ref('')
const newBody = ref('')
async function createThread() {
  if (!newTitle.value.trim() || !newBody.value.trim()) {
    createError.value = i18nT('discussion.formRequired')
    return
  }
  isCreating.value = true
  createError.value = ''
  try {
    const result = await discussionApi.create({
      domainId: apiDomainId.value,
      title: newTitle.value.trim(),
      body: newBody.value,
    })
    await router.push(domainPath(`/discussions/${result.discussion.id}`))
  } catch (error: unknown) {
    createError.value = getApiErrorMessage(error)
  } finally {
    isCreating.value = false
  }
}
</script>
<template>
  <section class="page">
    <div class="content-actionbar">
      <span class="content-tabs"
        ><RouterLink :to="domainPath('/discussions')">{{
          $t('discussion.title')
        }}</RouterLink
        ><span aria-hidden="true">/</span
        ><strong>{{ $t('discussion.newThread') }}</strong></span
      >
    </div>
    <PermissionGuard permission="discussion.create">
      <form class="card discussion-new-form" @submit.prevent="createThread">
        <label>
          {{ $t('discussion.threadTitle') }}
          <input v-model="newTitle" maxlength="200" required />
        </label>
        <div class="editor-field">
          <div class="field-label">
            {{ $t('discussion.opBody') }}
          </div>
          <MarkdownEditor v-model="newBody" />
        </div>

        <div class="button-row">
          <button class="primary" type="submit" :disabled="isCreating">
            {{ $t('discussion.publishThread') }}
          </button>
        </div>
      </form>
    </PermissionGuard>
  </section>
</template>
<style scoped>
form {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.content-actionbar {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px 0;
  border-bottom: 1px solid var(--border);
  margin-bottom: 14px;
}
.content-tabs {
  display: flex;
  align-items: center;
  gap: 10px;
  color: var(--muted);
}
label {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.checkbox-label {
  flex-direction: row;
}
</style>
