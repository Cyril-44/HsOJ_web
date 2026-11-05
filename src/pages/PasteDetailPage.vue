<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { NSwitch } from 'naive-ui'
import { useRoute, useRouter } from 'vue-router'
import { pasteApi, type Paste, type Page } from '../features/social/api'
import { useAuthStore } from '../features/auth/stores/auth'
import MarkdownEditor from '../shared/components/MarkdownEditor.vue'
import MarkdownRenderer from '../shared/components/MarkdownRenderer.vue'
import PaginationBar from '../shared/components/PaginationBar.vue'
import ConfirmDialog from '../shared/components/ConfirmDialog.vue'
import { getApiErrorMessage } from '../shared/api/http'
import { useNotificationMessage } from '../shared/notifications/notifications'

const route = useRoute(),
  router = useRouter(),
  auth = useAuthStore()
const id = computed(() =>
  route.params.id ? String(route.params.id) : undefined,
)
const current = ref<Paste>(),
  body = ref(''),
  isPublic = ref(false),
  editing = ref(!id.value),
  loading = ref(false),
  loadError = ref(''),
  saving = ref(false)
const history = ref<Page<Paste>>(),
  historyOpen = ref(false),
  historyLoading = ref(false),
  historyError = ref(''),
  historyPage = ref(1),
  preview = ref<Paste>(),
  previewLoading = ref(false),
  previewError = ref(''),
  selectedPreviewVersion = ref<number>()
const confirmation = ref<InstanceType<typeof ConfirmDialog>>()
const error = useNotificationMessage('error')
const canEdit = computed(
  () => !id.value || current.value?.ownerId === auth.user?.id,
)
const previewIsCurrent = computed(
  () =>
    Boolean(
      preview.value &&
        preview.value.version === selectedPreviewVersion.value &&
        !previewLoading.value &&
        !previewError.value,
    ),
)

let detailRequestId = 0
let historyRequestId = 0
let previewRequestId = 0
let saveRequestId = 0

onBeforeUnmount(() => {
  detailRequestId++
  historyRequestId++
  previewRequestId++
  saveRequestId++
})

async function load() {
  const request = ++detailRequestId
  const pasteId = id.value
  historyRequestId++
  previewRequestId++
  saveRequestId++
  current.value = undefined
  preview.value = undefined
  selectedPreviewVersion.value = undefined
  history.value = undefined
  historyOpen.value = false
  historyLoading.value = false
  historyError.value = ''
  historyPage.value = 1
  previewLoading.value = false
  previewError.value = ''
  loading.value = true
  loadError.value = ''
  saving.value = false
  body.value = ''
  isPublic.value = false
  editing.value = !pasteId
  try {
    if (pasteId) {
      const item = await pasteApi.detail(pasteId)
      if (request !== detailRequestId || pasteId !== id.value) return
      current.value = item
      body.value = item.body
      isPublic.value = item.isPublic
      editing.value = false
    }
  } catch (cause) {
    if (request === detailRequestId && pasteId === id.value)
      loadError.value = getApiErrorMessage(cause)
  } finally {
    if (request === detailRequestId && pasteId === id.value)
      loading.value = false
  }
}

async function save(restoreVersion?: number) {
  if (
    saving.value ||
    !canEdit.value ||
    previewLoading.value ||
    previewError.value
  )
    return
  const request = ++saveRequestId
  const detailRequest = detailRequestId
  const pasteId = id.value
  saving.value = true
  try {
    const item = await pasteApi.save(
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
      request !== saveRequestId ||
      detailRequest !== detailRequestId ||
      pasteId !== id.value
    )
      return
    current.value = item
    body.value = item.body
    isPublic.value = item.isPublic
    editing.value = false
    preview.value = undefined
    previewError.value = ''
    selectedPreviewVersion.value = undefined
    if (!pasteId) await router.replace(`/pastebin/${item.id}`)
    else if (historyOpen.value) await loadHistory(1)
  } catch (cause) {
    if (
      request === saveRequestId &&
      detailRequest === detailRequestId &&
      pasteId === id.value
    )
      /* A failed restore/save leaves the draft and selected revision intact. */
      error.value = getApiErrorMessage(cause)
  } finally {
    if (request === saveRequestId) saving.value = false
  }
}

async function loadHistory(page = 1) {
  const pasteId = id.value
  if (!pasteId || !historyOpen.value) return
  const request = ++historyRequestId
  historyPage.value = page
  historyLoading.value = true
  historyError.value = ''
  try {
    const result = await pasteApi.history(pasteId, page)
    if (
      request === historyRequestId &&
      pasteId === id.value &&
      historyOpen.value
    ) {
      history.value = result
      historyPage.value = result.page
    }
  } catch (cause) {
    if (
      request === historyRequestId &&
      pasteId === id.value &&
      historyOpen.value
    )
      historyError.value = getApiErrorMessage(cause)
  } finally {
    if (request === historyRequestId) historyLoading.value = false
  }
}

async function showVersion(version: number) {
  const pasteId = id.value
  if (!pasteId || !historyOpen.value) return
  const request = ++previewRequestId
  selectedPreviewVersion.value = version
  previewLoading.value = true
  previewError.value = ''
  try {
    const item = await pasteApi.detail(pasteId, version)
    if (
      request === previewRequestId &&
      pasteId === id.value &&
      historyOpen.value
    )
      preview.value = item
  } catch (cause) {
    if (
      request === previewRequestId &&
      pasteId === id.value &&
      historyOpen.value
    )
      previewError.value = getApiErrorMessage(cause)
  } finally {
    if (request === previewRequestId) previewLoading.value = false
  }
}

watch(id, () => void load(), { immediate: true })

function beginEdit() {
  if (saving.value || previewLoading.value || previewError.value) return
  editing.value = true
  preview.value = undefined
  selectedPreviewVersion.value = undefined
  previewError.value = ''
}

function cancelEdit() {
  if (saving.value || previewLoading.value || previewError.value) return
  editing.value = false
  body.value = current.value?.body ?? ''
  isPublic.value = current.value?.isPublic ?? false
}

function toggleHistory() {
  if (saving.value) return
  historyOpen.value = !historyOpen.value
  if (historyOpen.value) {
    void loadHistory(1)
    return
  }
  historyRequestId++
  previewRequestId++
  historyLoading.value = false
  previewLoading.value = false
  previewError.value = ''
  selectedPreviewVersion.value = preview.value?.version
}

function closePreview() {
  if (saving.value || previewLoading.value) return
  previewRequestId++
  preview.value = undefined
  selectedPreviewVersion.value = undefined
  previewError.value = ''
}
</script>

<template>
  <section
    class="page paste-detail"
    :aria-busy="loading || saving"
  >
    <div class="page-heading">
      <RouterLink to="/pastebin">
        ← {{ $t('nav.pastebin') }}
      </RouterLink>
      <h1>{{ id ? `#${id.slice(0, 8)}` : $t('social.newPaste') }}</h1>
      <span
        v-if="current"
        class="muted"
      >v{{ current.version }}</span>
    </div>
    <div
      class="detail-surface"
      :aria-busy="loading"
    >
      <template v-if="current || !id">
        <div class="card paste-actions">
          <template v-if="canEdit">
            <label
              v-if="editing"
              class="paste-public-toggle"
            >
              {{ $t('social.public') }}
              <NSwitch
                v-model:value="isPublic"
                :disabled="saving || previewLoading || Boolean(previewError)"
              />
            </label>
          </template>
          <div
            v-if="editing && canEdit"
            class="paste-edit-actions"
          >
            <button
              type="button"
              class="primary"
              :disabled="saving || previewLoading || Boolean(previewError) || !body.trim()"
              @click="save()"
            >
              {{ saving ? $t('common.loading') : $t('common.save') }}
            </button>
            <button
              v-if="id"
              type="button"
              :disabled="saving || previewLoading || Boolean(previewError)"
              @click="cancelEdit"
            >
              {{ $t('common.cancel') }}
            </button>
          </div>
          <div class="paste-action-group">
            <button
              v-if="id && canEdit && !editing"
              type="button"
              class="paste-action-button"
              :disabled="saving || previewLoading || Boolean(previewError)"
              :aria-label="$t('common.edit')"
              @click="beginEdit"
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                aria-hidden="true"
              >
                <path d="m15 5 4 4M4 20l4.2-.9L19 8.3a2.1 2.1 0 0 0-3-3L5.2 16.1 4 20Z" />
              </svg>
              <span>{{ $t('common.edit') }}</span>
            </button>
            <button
              v-if="id"
              type="button"
              class="paste-action-button"
              :class="{ active: historyOpen }"
              :disabled="saving"
              :aria-label="$t('social.history')"
              :aria-pressed="historyOpen"
              @click="toggleHistory"
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="8.5" />
                <path d="M12 7v5l3.2 1.8M4.5 5.5 3 7m0-3.5V7h3.5" />
              </svg>
              <span>{{ $t('social.history') }}</span>
            </button>
          </div>
        </div>
        <div
          class="paste-layout"
          :class="{ 'with-history': historyOpen }"
        >
          <aside
            v-if="historyOpen"
            class="card paste-history"
            :aria-busy="historyLoading"
          >
            <div
              v-if="historyError"
              class="history-error"
              role="alert"
            >
              <span>{{ historyError }}</span>
              <button
                type="button"
                @click="loadHistory(historyPage)"
              >
                {{ $t('common.retry') }}
              </button>
            </div>
            <button
              v-for="item in history?.items"
              :key="item.version"
              type="button"
              class="history-row"
              :class="{ active: selectedPreviewVersion === item.version }"
              :aria-pressed="selectedPreviewVersion === item.version"
              :disabled="historyLoading || saving"
              @click="showVersion(item.version)"
            >
              <strong>#{{ item.version }}</strong>
              <time>{{ new Date(item.updatedAt).toLocaleString() }}</time>
            </button>
            <p
              v-if="history && history.total === 0 && !historyLoading && !historyError"
              class="history-empty muted"
            >
              {{ $t('common.empty') }}
            </p>
            <PaginationBar
              v-if="history"
              :page="history.page"
              :pages="Math.ceil(history.total / history.pageSize)"
              :total="history.total"
              @update:page="loadHistory"
            />
            <Transition name="pane-mask">
              <div
                v-if="historyLoading"
                class="pane-loading-mask"
                role="status"
                aria-live="polite"
              >
                <span class="loading-spinner" aria-hidden="true" />
                <span>{{ $t('common.loading') }}</span>
              </div>
            </Transition>
          </aside>
          <article
            class="card paste-body"
            :aria-busy="previewLoading"
          >
            <div
              class="paste-body-content"
              :inert="saving || previewLoading || Boolean(previewError) || undefined"
            >
              <template v-if="preview">
                <div class="preview-heading">
                  <span>{{ $t('social.history') }} #{{ preview.version }}</span>
                  <button
                    v-if="canEdit"
                    type="button"
                    :disabled="saving || !previewIsCurrent"
                    @click="confirmation?.show()"
                  >
                    {{ $t('common.restore') }}
                  </button>
                  <button
                    type="button"
                    :disabled="saving || previewLoading"
                    @click="closePreview"
                  >
                    {{ $t('common.close') }}
                  </button>
                </div>
                <MarkdownRenderer :source="preview.body" />
              </template>
              <MarkdownEditor
                v-else-if="editing && canEdit"
                v-model="body"
                height="min(65vh, 650px)"
              />
              <MarkdownRenderer
                v-else
                :source="current?.body ?? ''"
              />
            </div>
            <Transition name="pane-mask">
              <div
                v-if="previewLoading"
                class="pane-loading-mask"
                role="status"
                aria-live="polite"
              >
                <span class="loading-spinner" aria-hidden="true" />
                <span>{{ $t('common.loading') }}</span>
              </div>
            </Transition>
            <Transition name="pane-mask">
              <div
                v-if="previewError && !previewLoading"
                class="pane-error-mask"
                role="alert"
              >
                <span>{{ previewError }}</span>
                <button
                  v-if="selectedPreviewVersion"
                  type="button"
                  @click="showVersion(selectedPreviewVersion)"
                >
                  {{ $t('common.retry') }}
                </button>
              </div>
            </Transition>
          </article>
        </div>
        <ConfirmDialog
          ref="confirmation"
          :title="$t('common.restore')"
          :message="$t('social.restorePaste')"
          @confirm="previewIsCurrent && preview && save(preview.version)"
        />
      </template>
      <div
        v-else-if="loadError"
        class="card detail-error"
        role="alert"
      >
        <span>{{ loadError }}</span>
        <button
          type="button"
          @click="load"
        >
          {{ $t('common.retry') }}
        </button>
      </div>
      <Transition name="pane-mask">
        <div
          v-if="loading"
          class="detail-loading-mask"
          role="status"
          aria-live="polite"
        >
          <span class="loading-spinner" aria-hidden="true" />
          <span>{{ $t('common.loading') }}</span>
        </div>
      </Transition>
    </div>
  </section>
</template>

<style scoped>
.detail-surface {
  position: relative;
  min-height: 240px;
}
.paste-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  padding: 10px 14px;
}
.paste-edit-actions,
.paste-action-group {
  display: inline-flex;
  align-items: center;
}
.paste-edit-actions {
  gap: 8px;
}
.paste-public-toggle {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-right: auto;
}
.paste-action-group {
  overflow: hidden;
  border: 1px solid var(--border);
  border-radius: 9px;
  background: var(--surface-raised);
}
.paste-action-button {
  display: inline-flex;
  min-height: 38px;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 7px 12px;
  border: 0;
  border-right: 1px solid var(--border);
  border-radius: 0;
  background: transparent;
  color: var(--muted);
  cursor: pointer;
  font: inherit;
  font-size: 0.92rem;
  font-weight: 600;
  transition:
    color 150ms ease,
    background-color 150ms ease;
}
.paste-action-button:last-child {
  border-right: 0;
}
.paste-action-button svg {
  width: 17px;
  height: 17px;
  flex: none;
  stroke: currentColor;
  stroke-linecap: round;
  stroke-linejoin: round;
  stroke-width: 1.8;
}
.paste-action-button:hover:not(:disabled),
.paste-action-button:focus-visible,
.paste-action-button.active {
  background: var(--primary-soft);
  color: var(--primary);
}
.paste-action-button:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: -2px;
}
.paste-action-button:disabled {
  cursor: not-allowed;
  opacity: 0.52;
}
.paste-layout {
  display: grid;
  min-width: 0;
  gap: 12px;
}
.with-history {
  grid-template-columns: 250px minmax(0, 1fr);
}
.paste-history {
  position: sticky;
  top: 72px;
  align-self: start;
  max-height: 75vh;
  overflow: auto;
  padding: 8px;
}
.paste-history[aria-busy='true'] {
  min-height: 92px;
}
.history-row {
  display: flex;
  width: 100%;
  flex-direction: column;
  gap: 3px;
  padding: 9px 10px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--text);
  cursor: pointer;
  text-align: left;
  transition:
    background-color 140ms,
    box-shadow 140ms,
    color 140ms;
}
.history-row:focus-visible,
.history-row.active {
  background: var(--primary-soft);
  box-shadow: inset 3px 0 var(--primary);
  color: var(--primary);
}
.history-row:hover:not(:disabled):not(.active):not(:focus-visible) {
  background: var(--primary-soft-hover);
}
.history-row:disabled {
  cursor: wait;
}
.history-row time {
  color: var(--muted);
  font-size: 11px;
}
.history-error,
.detail-error,
.pane-error-mask {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  flex-wrap: wrap;
  color: var(--text);
  text-align: center;
}
.history-error {
  justify-content: space-between;
  padding: 8px 4px 12px;
  font-size: 0.9rem;
}
.history-empty {
  padding: 14px 8px;
  text-align: center;
}
.detail-error {
  min-height: 150px;
}
.paste-body {
  position: relative;
  min-width: 0;
  min-height: 220px;
}
.paste-body-content {
  min-width: 0;
}
.preview-heading {
  display: flex;
  align-items: center;
  gap: 8px;
  border-bottom: 1px solid var(--border);
  padding-bottom: 10px;
  margin-bottom: 14px;
}
.preview-heading span {
  margin-right: auto;
  font-weight: 600;
}
.detail-loading-mask,
.pane-loading-mask,
.pane-error-mask {
  position: absolute;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  border: 1px solid color-mix(in srgb, var(--primary) 22%, var(--border));
  background: color-mix(in srgb, var(--surface) 83%, transparent);
  color: var(--text);
  backdrop-filter: blur(4px);
}
.detail-loading-mask {
  inset: 0;
  min-height: 240px;
  border-radius: var(--radius);
}
.pane-loading-mask,
.pane-error-mask {
  inset: 0;
  border-radius: var(--radius);
}
.pane-error-mask {
  flex-direction: column;
  padding: 20px;
  background: color-mix(in srgb, var(--surface) 94%, transparent);
}
.loading-spinner {
  width: 19px;
  height: 19px;
  flex: none;
  border: 2px solid color-mix(in srgb, var(--primary) 28%, transparent);
  border-top-color: var(--primary);
  border-radius: 50%;
  animation: paste-spin 700ms linear infinite;
}
.pane-mask-enter-active,
.pane-mask-leave-active {
  transition:
    opacity 150ms ease,
    transform 150ms ease;
}
.pane-mask-enter-from,
.pane-mask-leave-to {
  opacity: 0;
  transform: translateY(3px);
}
@keyframes paste-spin {
  to { transform: rotate(360deg); }
}
@media (max-width: 720px) {
  .paste-actions {
    padding: 9px 10px;
  }
  .with-history {
    grid-template-columns: minmax(0, 1fr);
  }
  .paste-history {
    position: relative;
    top: auto;
    max-height: 220px;
  }
  .paste-action-button {
    min-height: 40px;
    padding-inline: 10px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .loading-spinner {
    animation: none;
  }
  .pane-mask-enter-active,
  .pane-mask-leave-active,
  .paste-action-button,
  .history-row {
    transition-duration: 0.01ms;
  }
}
</style>
