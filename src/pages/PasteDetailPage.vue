<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { NSwitch } from 'naive-ui'
import { useRoute, useRouter } from 'vue-router'
import { pasteApi, type Paste } from '../features/social/api'
import { useAuthStore } from '../features/auth/stores/auth'
import MarkdownEditor from '../shared/components/MarkdownEditor.vue'
import MarkdownRenderer from '../shared/components/MarkdownRenderer.vue'
import ReasonAction from '../shared/components/ReasonAction.vue'
import ContentHistoryDrawer, {
  type ContentHistoryDetail,
  type ContentHistoryEntry,
} from '../shared/content/ContentHistoryDrawer.vue'
import { getApiErrorMessage } from '../shared/api/http'
import { useNotificationMessage } from '../shared/notifications/notifications'

const route = useRoute(),
  router = useRouter(),
  auth = useAuthStore()
const id = computed(() =>
  route.params.id ? String(route.params.id) : undefined,
)
const current = ref<Paste>()
const body = ref('')
const isPublic = ref(false)
const editing = ref(!id.value)
const loading = ref(false)
const saving = ref(false)
const loadError = ref('')
const historyOpen = ref(false)
const error = useNotificationMessage('error')
const success = useNotificationMessage('success', true)
const canEdit = computed(
  () => !id.value || current.value?.ownerId === auth.user?.id,
)
let detailRequest = 0
let saveRequest = 0
let historyRequest = 0
onBeforeUnmount(() => {
  detailRequest++
  saveRequest++
  historyRequest++
})

async function load() {
  const request = ++detailRequest
  const pasteId = id.value
  saveRequest++
  historyRequest++
  current.value = undefined
  historyOpen.value = false
  saving.value = false
  loading.value = true
  loadError.value = ''
  body.value = ''
  isPublic.value = false
  editing.value = !pasteId
  try {
    if (pasteId) {
      const result = await pasteApi.detail(pasteId)
      if (request !== detailRequest || pasteId !== id.value) return
      current.value = result
      body.value = result.body
      isPublic.value = result.isPublic
      editing.value = false
    }
  } catch (cause) {
    if (request === detailRequest && pasteId === id.value)
      loadError.value = getApiErrorMessage(cause)
  } finally {
    if (request === detailRequest && pasteId === id.value) loading.value = false
  }
}
watch(id, () => void load(), { immediate: true, flush: 'sync' })

async function save(restoreVersion?: number) {
  if (saving.value || !canEdit.value) return
  const request = ++saveRequest
  const detailVersion = detailRequest
  const pasteId = id.value
  saving.value = true
  try {
    const result = await pasteApi.save(
      pasteId,
      restoreVersion
        ? { expectedVersion: current.value?.version ?? 0, restoreVersion }
        : {
            expectedVersion: current.value?.version ?? 0,
            body: body.value,
            isPublic: isPublic.value,
          },
    )
    if (
      request !== saveRequest ||
      detailVersion !== detailRequest ||
      pasteId !== id.value
    )
      return
    current.value = result
    body.value = result.body
    isPublic.value = result.isPublic
    editing.value = false
    historyOpen.value = false
    if (!pasteId) await router.replace(`/pastebin/${result.id}`)
  } catch (cause) {
    if (
      request === saveRequest &&
      detailVersion === detailRequest &&
      pasteId === id.value
    )
      error.value = getApiErrorMessage(cause)
  } finally {
    if (request === saveRequest) saving.value = false
  }
}
function beginEdit() {
  if (!saving.value && canEdit.value) {
    editing.value = true
    body.value = current.value?.body ?? ''
    isPublic.value = current.value?.isPublic ?? false
  }
}
async function deletePaste(reason: string) {
  const paste = current.value
  if (!paste || !canEdit.value || saving.value) return
  saving.value = true
  try {
    await pasteApi.delete(paste.id, {
      expectedVersion: paste.version,
      reason,
    })
    success.value = 'social.pasteDeleted'
    await router.push('/pastebin')
  } catch (cause) {
    error.value = getApiErrorMessage(cause)
  } finally {
    saving.value = false
  }
}
function cancelEdit() {
  if (!saving.value) {
    editing.value = false
    body.value = current.value?.body ?? ''
    isPublic.value = current.value?.isPublic ?? false
  }
}
function toggleHistory() {
  if (canEdit.value && id.value && !saving.value)
    historyOpen.value = !historyOpen.value
}
function closeHistory() {
  historyOpen.value = false
  historyRequest++
}

const historyLoadPage = async (page: number) => {
  const request = ++historyRequest
  const pasteId = id.value
  if (!pasteId || !canEdit.value) throw new Error('Paste history unavailable')
  const result = await pasteApi.history(pasteId, page)
  if (request !== historyRequest || pasteId !== id.value || !historyOpen.value)
    throw new Error('History request superseded')
  return {
    ...result,
    items: result.items.map((item) => ({
      id: `${item.id}:${item.version}`,
      revisionNo: item.version,
      createdAt: item.updatedAt,
    })) as ContentHistoryEntry[],
  }
}
const historyLoadRevision = async (
  version: number,
): Promise<ContentHistoryDetail> => {
  const request = historyRequest
  const pasteId = id.value
  if (!pasteId || !canEdit.value) throw new Error('Paste history unavailable')
  const result = await pasteApi.detail(pasteId, version)
  if (request !== historyRequest || pasteId !== id.value || !historyOpen.value)
    throw new Error('History request superseded')
  return {
    id: `${result.id}:${result.version}`,
    revisionNo: result.version,
    createdAt: result.updatedAt,
    body: result.body,
  }
}
</script>

<template>
  <section class="page paste-detail" :aria-busy="loading || saving">
    <div class="paste-heading">
      <RouterLink to="/pastebin">← {{ $t('nav.pastebin') }}</RouterLink>
      <h1>{{ id ? `#${id.slice(0, 8)}` : $t('social.newPaste') }}</h1>
      <span v-if="current && canEdit && editing" class="muted"
        >v{{ current.version }}</span
      >
      <div class="paste-actions-right editor-save-actions">
        <button
          v-if="id && canEdit && !editing"
          type="button"
          class="secondary editor-action editor-action--neutral"
          :disabled="saving"
          @click="beginEdit"
        >
          {{ $t('common.edit') }}
        </button>
        <button
          v-if="id && canEdit"
          type="button"
          class="secondary editor-action editor-action--neutral"
          :class="{ active: historyOpen }"
          :disabled="saving"
          :aria-pressed="historyOpen"
          @click="toggleHistory"
        >
          {{ $t('social.history') }}
        </button>
        <ReasonAction
          v-if="id && canEdit && !editing"
          :action-label="$t('social.deletePaste')"
          :auto-reason="$t('social.reasons.deletePaste')"
          button-class="secondary editor-action editor-action--danger"
          :disabled="saving"
          @run="deletePaste"
        />
      </div>
    </div>
    <div class="paste-detail-surface" :aria-busy="loading">
      <template v-if="current || !id">
        <div v-if="editing && canEdit" class="paste-options paste-actions">
          <label v-if="canEdit && editing" class="paste-public-toggle"
            >{{ $t('social.public')
            }}<NSwitch v-model:value="isPublic" :disabled="saving"
          /></label>
          <div class="paste-edit-actions">
            <button
              type="button"
              class="primary"
              :disabled="saving || !body.trim()"
              @click="save()"
            >
              {{ saving ? $t('common.loading') : $t('common.save') }}
            </button>
            <button
              v-if="id"
              type="button"
              class="secondary"
              :disabled="saving"
              @click="cancelEdit"
            >
              {{ $t('common.cancel') }}
            </button>
          </div>
        </div>
        <article class="card paste-body" :aria-busy="saving">
          <MarkdownEditor
            v-if="editing && canEdit"
            v-model="body"
            height="min(65vh, 650px)"
          />
          <MarkdownRenderer v-else :source="current?.body ?? ''" />
          <div
            v-if="saving"
            class="paste-global-mask"
            role="status"
            aria-live="polite"
          >
            <span class="paste-spinner" aria-hidden="true" />{{
              $t('common.loading')
            }}
          </div>
        </article>
        <ContentHistoryDrawer
          :open="historyOpen && canEdit"
          :resource-key="id ?? 'new'"
          :title="$t('social.history')"
          :current-version="current?.version ?? 1"
          :restore-confirm-message="$t('social.restorePaste')"
          :load-page="historyLoadPage"
          :load-revision="historyLoadRevision"
          :can-restore="canEdit"
          :restoring="saving"
          @close="closeHistory"
          @restore="(revision) => save(revision.revisionNo)"
        />
      </template>
      <div v-else-if="loadError" class="card detail-error" role="alert">
        <span>{{ loadError }}</span
        ><button type="button" @click="load">{{ $t('common.retry') }}</button>
      </div>
      <div
        v-if="loading"
        class="paste-global-mask paste-page-mask"
        role="status"
        aria-live="polite"
      >
        <span class="paste-spinner" aria-hidden="true" />{{
          $t('common.loading')
        }}
      </div>
    </div>
  </section>
</template>

<style scoped>
.paste-heading {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 12px;
}
.paste-heading h1 {
  margin: 0;
  font-size: 1.25rem;
}
.paste-actions-right {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  max-width: 100%;
  margin-left: auto;
}
.paste-actions-right :deep(.editor-action) {
  --action-color: light-dark(#0369a1, #7dd3fc);
  --action-background: color-mix(
    in srgb,
    var(--action-color) 10%,
    var(--surface)
  );
  --action-border: color-mix(in srgb, var(--action-color) 30%, var(--surface));
  --button-hover-overlay: #38bdf81a;
  min-height: 34px;
  padding: 7px 12px;
  border: 1px solid var(--action-border);
  color: var(--action-color);
  background: var(--action-background);
  font-size: 0.8125rem;
  font-weight: 600;
  line-height: 18px;
  white-space: nowrap;
}
.paste-actions-right :deep(.editor-action--danger) {
  --action-color: light-dark(#be123c, #fda4af);
  --button-hover-overlay: #f43f5e1a;
}
.paste-actions-right :deep(.editor-action--neutral) {
  --action-color: var(--text);
  --action-background: var(--surface);
  --action-border: var(--border);
}
.paste-detail-surface {
  position: relative;
  min-height: 240px;
}
.paste-options {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  padding: 10px 14px;
  margin-bottom: 12px;
}
.paste-public-toggle {
  display: flex;
  align-items: center;
  gap: 12px;
}
.paste-edit-actions {
  display: flex;
  gap: 8px;
  margin-left: auto;
}
.paste-body {
  position: relative;
  min-height: 240px;
}
.detail-error {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  min-height: 150px;
}
.paste-global-mask {
  position: absolute;
  z-index: 3;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  background: color-mix(in srgb, var(--surface) 78%, transparent);
  backdrop-filter: blur(4px);
  border-radius: var(--radius);
}
.paste-page-mask {
  position: fixed;
  z-index: 1000;
  inset: 0;
  border-radius: 0;
}
.paste-spinner {
  width: 20px;
  height: 20px;
  border: 2px solid color-mix(in srgb, var(--primary) 25%, transparent);
  border-top-color: var(--primary);
  border-radius: 50%;
  animation: paste-spin 0.7s linear infinite;
}
@keyframes paste-spin {
  to {
    transform: rotate(360deg);
  }
}
@media (max-width: 650px) {
  .paste-heading {
    align-items: flex-start;
  }
  .paste-actions-right {
    width: 100%;
    margin: 0;
  }
  .paste-actions-right :deep(.editor-action) {
    flex: 1;
  }
}
</style>
