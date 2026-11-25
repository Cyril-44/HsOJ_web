<script setup lang="ts">
import { computed, nextTick, ref, shallowRef, watch } from 'vue'
import MarkdownRenderer from '../components/MarkdownRenderer.vue'
import IconButton from '../components/IconButton.vue'
import ReasonAction from '../components/ReasonAction.vue'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import UserIdentity from '../components/UserIdentity.vue'
import type { ContentRevisionPage } from './types'
import { getApiErrorMessage } from '../api/http'

export type ContentHistoryEntry = {
  id: string
  revisionNo: number
  state?: string
  changedBy?: string
  reason?: string
  createdAt: string
  title?: string
}
export type ContentHistoryDetail = ContentHistoryEntry & { body: string }

const props = defineProps<{
  open: boolean
  title: string
  resourceKey: string
  currentVersion: number
  restoreConfirmMessage?: string
  loadPage: (page: number) => Promise<ContentRevisionPage<ContentHistoryEntry>>
  loadRevision: (revisionNo: number) => Promise<ContentHistoryDetail>
  canRestore?: boolean
  restoring?: boolean
  loadingMaskScope?: 'viewport' | 'preview'
}>()
const emit = defineEmits<{
  close: []
  restore: [revision: ContentHistoryDetail, reason: string]
}>()
const dialog = ref<HTMLDialogElement>()
const entries = ref<ContentHistoryEntry[]>([])
const selected = ref<ContentHistoryDetail>()
const page = ref(1)
const total = ref(0)
const pageSize = ref(20)
const loading = ref(false)
const listLoading = ref(false)
const error = ref('')
const requestedVersion = ref(0)
const confirmation = ref<InstanceType<typeof ConfirmDialog>>()
const pendingRestore = shallowRef<{
  revision: ContentHistoryDetail
  reason: string
  resourceKey: string
  generation: number
}>()
let generation = 0
let detailRequestId = 0

const pages = computed(() =>
  Math.max(1, Math.ceil(total.value / pageSize.value)),
)

async function inspect(version: number) {
  const request = ++detailRequestId
  const lifecycle = generation
  const resourceKey = props.resourceKey
  requestedVersion.value = version
  loading.value = true
  error.value = ''
  try {
    const result = await props.loadRevision(version)
    if (
      request !== detailRequestId ||
      lifecycle !== generation ||
      !props.open ||
      resourceKey !== props.resourceKey
    )
      return
    selected.value = result
  } catch (cause) {
    if (
      request === detailRequestId &&
      lifecycle === generation &&
      props.open &&
      resourceKey === props.resourceKey
    ) {
      selected.value = undefined
      error.value = getApiErrorMessage(cause)
    }
  } finally {
    if (request === detailRequestId && lifecycle === generation)
      loading.value = false
  }
}

async function load(nextPage = 1) {
  const request = ++generation
  detailRequestId++
  const resourceKey = props.resourceKey
  page.value = nextPage
  listLoading.value = true
  error.value = ''
  try {
    const result = await props.loadPage(nextPage)
    if (
      request !== generation ||
      !props.open ||
      resourceKey !== props.resourceKey
    )
      return
    entries.value = result.items
    total.value = result.total
    page.value = result.page
    pageSize.value = result.pageSize
    const pick = result.items.some(
      (entry) => entry.revisionNo === selected.value?.revisionNo,
    )
      ? selected.value!.revisionNo
      : (result.items.find((entry) => entry.revisionNo === props.currentVersion)
          ?.revisionNo ?? result.items[0]?.revisionNo)
    if (pick != null) await inspect(pick)
    else selected.value = undefined
  } catch (cause) {
    if (
      request === generation &&
      props.open &&
      resourceKey === props.resourceKey
    ) {
      selected.value = undefined
      error.value = getApiErrorMessage(cause)
    }
  } finally {
    if (request === generation) listLoading.value = false
  }
}

watch(
  () => props.open,
  (open) => {
    if (!open) {
      invalidate()
      selected.value = undefined
      dialog.value?.close()
      return
    }
    const request = ++generation
    void nextTick(() => {
      if (request !== generation || !props.open) return
      if (!dialog.value?.open) dialog.value?.showModal()
      dialog.value
        ?.querySelector<HTMLButtonElement>('.history-close')
        ?.focus({ preventScroll: true })
      void load(1)
    })
  },
  { immediate: true },
)
watch(
  () => props.resourceKey,
  (resourceKey, previous) => {
    if (previous == null || resourceKey === previous) return
    invalidate()
    entries.value = []
    selected.value = undefined
    total.value = 0
    page.value = 1
    error.value = ''
    if (props.open) {
      dialog.value?.close()
      emit('close')
    }
  },
)
watch(
  () => props.currentVersion,
  (version, previous) => {
    if (props.open && previous != null && version !== previous) {
      pendingRestore.value = undefined
      selected.value = undefined
      void load(1)
    }
  },
)

function close() {
  invalidate()
  emit('close')
}

function requestRestore(reason: string) {
  const revision = selected.value
  if (
    !revision ||
    !props.open ||
    !props.canRestore ||
    loading.value ||
    listLoading.value ||
    props.restoring ||
    revision.revisionNo === props.currentVersion
  )
    return
  const request = {
    revision,
    reason,
    resourceKey: props.resourceKey,
    generation,
  }
  pendingRestore.value = request
  void nextTick(() => {
    if (pendingRestore.value === request) confirmation.value?.show()
  })
}

function confirmRestore() {
  const request = pendingRestore.value
  pendingRestore.value = undefined
  if (
    !request ||
    request.resourceKey !== props.resourceKey ||
    request.generation !== generation ||
    !props.open ||
    !props.canRestore ||
    loading.value ||
    listLoading.value ||
    props.restoring ||
    selected.value?.id !== request.revision.id ||
    selected.value?.revisionNo !== request.revision.revisionNo ||
    request.revision.revisionNo === props.currentVersion
  )
    return
  emit('restore', request.revision, request.reason)
}

function cancelRestore() {
  pendingRestore.value = undefined
}

function trapMaskedTab(event: KeyboardEvent) {
  if (event.key !== 'Tab' || !(loading.value || listLoading.value)) return
  const candidates = dialog.value?.querySelectorAll<HTMLElement>(
    'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
  )
  const focusable = [...(candidates ?? [])].filter(
    (element) => !element.closest('[inert]') && element.offsetParent !== null,
  )
  if (!focusable.length) {
    event.preventDefault()
    dialog.value?.focus({ preventScroll: true })
    return
  }
  const first = focusable[0]
  const last = focusable[focusable.length - 1]
  const active = document.activeElement
  if (
    (event.shiftKey && (active === first || !dialog.value?.contains(active))) ||
    (!event.shiftKey && (active === last || !dialog.value?.contains(active)))
  ) {
    event.preventDefault()
    ;(event.shiftKey ? last : first).focus({ preventScroll: true })
  }
}

function invalidate() {
  generation++
  detailRequestId++
  pendingRestore.value = undefined
  loading.value = false
  listLoading.value = false
}
</script>

<template>
  <dialog
    ref="dialog"
    class="content-history-drawer"
    :class="{
      'content-history-drawer--clear-backdrop': loadingMaskScope === 'preview',
    }"
    :aria-label="title"
    :aria-busy="loading || listLoading"
    tabindex="-1"
    @keydown="trapMaskedTab"
    @cancel.prevent="close"
    @click="
      (event) => {
        if (event.target === dialog) close()
      }
    "
  >
    <header class="history-header">
      <h2>{{ title }}</h2>
      <div class="history-header-actions">
        <ReasonAction
          v-if="canRestore && selected"
          :action-label="$t('common.restore')"
          :auto-reason="
            $t('contentHistory.restoreReason', {
              revisionNo: selected.revisionNo,
            })
          "
          :disabled="
            loading ||
            listLoading ||
            restoring ||
            selected.revisionNo === currentVersion
          "
          @run="requestRestore"
        />
        <IconButton class="history-close" @click="close" />
      </div>
    </header>
    <p v-if="error" class="history-error" role="alert">
      {{ error }}
      <button
        type="button"
        class="secondary"
        @click="requestedVersion ? inspect(requestedVersion) : load(page)"
      >
        {{ $t('common.retry') }}
      </button>
    </p>
    <div class="history-columns">
      <nav
        class="history-list"
        :aria-label="title"
        :aria-busy="listLoading"
        :inert="loading || listLoading || undefined"
      >
        <button
          v-for="entry in entries"
          :key="entry.id"
          type="button"
          :class="{ active: selected?.revisionNo === entry.revisionNo }"
          :aria-current="
            selected?.revisionNo === entry.revisionNo ? 'true' : undefined
          "
          :disabled="loading || listLoading"
          @click="inspect(entry.revisionNo)"
        >
          <strong
            >v{{ entry.revisionNo
            }}<span v-if="entry.revisionNo === currentVersion">
              · {{ $t('contentHistory.current') }}</span
            ></strong
          >
          <span v-if="entry.reason">{{ entry.reason }}</span>
          <UserIdentity
            v-if="entry.changedBy"
            :user-id="entry.changedBy"
            :link="false"
            compact
          />
          <small>{{ new Date(entry.createdAt).toLocaleString() }}</small>
        </button>
        <p v-if="!entries.length && !listLoading" class="muted">
          {{ $t('common.empty') }}
        </p>
        <div class="history-pages">
          <IconButton
            icon="previous"
            :label="$t('contentHistory.previous')"
            :disabled="page <= 1 || listLoading"
            @click="load(page - 1)"
          />
          <span>{{ page }} / {{ pages }}</span>
          <IconButton
            icon="next"
            :label="$t('contentHistory.next')"
            :disabled="page >= pages || listLoading"
            @click="load(page + 1)"
          />
        </div>
      </nav>
      <section
        class="history-preview"
        :aria-busy="loading"
        :inert="loading || listLoading || undefined"
      >
        <div v-if="selected" class="preview-meta">
          <strong>{{ selected.title || `v${selected.revisionNo}` }}</strong>
          <UserIdentity
            v-if="selected.changedBy"
            :user-id="selected.changedBy"
            compact
          />
          <span class="muted">{{
            new Date(selected.createdAt).toLocaleString()
          }}</span>
        </div>
        <MarkdownRenderer v-if="selected" :source="selected.body" />
        <p v-else-if="!loading" class="muted">{{ $t('common.empty') }}</p>
        <div
          v-if="(loading || listLoading) && loadingMaskScope === 'preview'"
          class="history-loading-mask history-preview-mask"
          role="status"
          aria-live="polite"
          :aria-label="title"
        >
          <span class="history-spinner" aria-hidden="true" />
        </div>
      </section>
    </div>
    <div
      v-if="(loading || listLoading) && loadingMaskScope !== 'preview'"
      class="history-loading-mask history-viewport-mask"
      role="status"
      aria-live="polite"
      :aria-label="title"
    >
      <span class="history-spinner" aria-hidden="true" />
    </div>
  </dialog>
  <Teleport to="body">
    <ConfirmDialog
      v-if="pendingRestore"
      class="content-history-confirm"
      ref="confirmation"
      :title="$t('common.restore')"
      :message="
        restoreConfirmMessage ||
        $t('contentHistory.restoreConfirm', {
          revisionNo: pendingRestore.revision.revisionNo,
        })
      "
      @confirm="confirmRestore"
      @cancel="cancelRestore"
    />
  </Teleport>
</template>

<style scoped>
.content-history-drawer {
  position: fixed;
  inset: 0 0 0 auto;
  width: min(1100px, 96vw);
  height: 100dvh;
  max-width: 100vw;
  max-height: 100dvh;
  margin: 0;
  padding: 20px;
  border: 0;
  background: var(--surface);
  color: var(--text);
  box-shadow: -8px 0 30px #0004;
  overflow: hidden;
}
.content-history-drawer[open] {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.content-history-drawer::backdrop {
  background: #0009;
}
.content-history-drawer--clear-backdrop::backdrop {
  background: #0005;
  backdrop-filter: none;
}
.history-header,
.history-header-actions,
.history-pages {
  display: flex;
  align-items: center;
  gap: 8px;
}
.history-header {
  justify-content: space-between;
  flex: none;
}
.history-header h2 {
  margin: 0;
  font-size: 1.1rem;
}
.history-header-actions {
  justify-content: flex-end;
}
.history-columns {
  display: grid;
  grid-template-columns: minmax(200px, 27%) minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
  gap: 20px;
  flex: 1;
  min-height: 0;
}
.history-list,
.history-preview {
  min-width: 0;
  min-height: 0;
  overflow: auto;
  overscroll-behavior: contain;
}
.history-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  scrollbar-gutter: stable;
}
.history-list > button {
  display: grid;
  flex-shrink: 0;
  overflow-wrap: anywhere;
  gap: 4px;
  text-align: left;
  padding: 10px;
  border: 0;
  background: transparent;
  color: inherit;
  transition:
    background-color 140ms,
    box-shadow 140ms;
}
.history-list > button.active {
  background: var(--primary-soft);
  color: var(--primary);
}
.history-list > button:focus-visible {
  background: var(--primary-soft);
  box-shadow: inset 3px 0 var(--primary);
}
.history-list > button:not(.active):hover:not(:focus-visible) {
  background: var(--primary-soft-hover);
}
.history-list small {
  color: var(--muted);
}
.history-pages {
  position: sticky;
  bottom: 0;
  justify-content: space-between;
  margin-top: auto;
  padding: 8px 0;
  background: var(--surface);
}
.history-preview {
  position: relative;
  padding: 2px 12px 16px;
}
.preview-meta {
  display: flex;
  gap: 14px;
  align-items: center;
  border-bottom: 1px solid var(--border);
  padding: 8px 0 14px;
  margin-bottom: 14px;
}
.history-error {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
}
.history-loading-mask {
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  background: color-mix(in srgb, var(--surface) 76%, transparent);
  backdrop-filter: blur(5px);
  font-weight: 600;
  pointer-events: auto;
}
.history-viewport-mask {
  position: fixed;
  inset: 0;
}
.history-preview-mask {
  position: absolute;
  z-index: 1;
  border-radius: var(--radius);
}
.history-spinner {
  width: 20px;
  height: 20px;
  border: 2px solid color-mix(in srgb, var(--primary) 25%, transparent);
  border-top-color: var(--primary);
  border-radius: 50%;
  animation: history-spin 0.7s linear infinite;
}
@keyframes history-spin {
  to {
    transform: rotate(360deg);
  }
}
@media (max-width: 700px) {
  .content-history-drawer {
    width: 100vw;
    padding: 12px;
  }
  .history-columns {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: minmax(0, 30%) minmax(0, 1fr);
    gap: 8px;
  }
  .history-preview {
    padding: 2px 4px;
  }
}
</style>
