<script setup lang="ts">
import '../features/problem/testdata-recovery'
import { validateDraft } from '../features/problem/testdata-draft'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { useAuthStore } from '../features/auth/stores/auth'
import { useDomain } from '../shared/domain/useDomain'
import { resourceGeneration } from '../shared/files/resources'
import { getApiErrorMessage } from '../shared/api/http'
import { notify } from '../shared/notifications/notifications'
import ReasonAction from '../shared/components/ReasonAction.vue'
import TestdataWorkspaceEditor from '../features/problem/components/TestdataWorkspaceEditor.vue'
import {
  emptyWorkspace,
  prepareWorkspace,
  testdataWorkspaceApi,
  workspaceFromSnapshot,
  workspaceSignature,
  type TestdataDocument,
  type TestdataHistoryEntry,
  type TestdataSnapshot,
} from '../features/problem/testdata-workspace'
const route = useRoute(),
  auth = useAuthStore(),
  { domainPath } = useDomain(),
  { t } = useI18n()
const slug = computed(() => String(route.params.slug ?? ''))
const document = ref(emptyWorkspace()),
  version = ref(0),
  saved = ref('')
const loading = ref(true),
  ready = ref(false),
  saving = ref(false),
  uploading = ref(false),
  paused = ref(false)
const loadError = ref(''),
  restoreDialog = ref<HTMLDialogElement>(),
  history = ref<TestdataHistoryEntry[]>([])
const restoreReasons = ref<Record<number, string>>({})
const dirty = computed(() => workspaceSignature(document.value) !== saved.value)
const recoveryKey = computed(
  () => `oj.testdata-draft:${auth.user?.id ?? 'anonymous'}:${slug.value}`,
)
const busy = computed(
  () => loading.value || saving.value || uploading.value || !ready.value,
)
let timer: ReturnType<typeof setTimeout> | undefined
let pending: Promise<boolean> | undefined
let context = 0
let alive = true
function persistRecovery() {
  if (!ready.value || !auth.user || !dirty.value) return
  try {
    localStorage.setItem(
      recoveryKey.value,
      JSON.stringify({
        version: version.value,
        document: document.value,
        reason: t('testdataWorkspace.reasons.recoverLocal'),
      }),
    )
  } catch {
    notify(t('testdataWorkspace.recoveryStorageFailed'), 'error')
  }
}
function accept(snapshot: TestdataSnapshot) {
  version.value = snapshot.version
  document.value = workspaceFromSnapshot(snapshot)
  saved.value = workspaceSignature(document.value)
}
async function load() {
  const run = ++context
  ready.value = false
  loading.value = true
  loadError.value = ''
  paused.value = false
  try {
    const snapshot = await testdataWorkspaceApi.read(slug.value)
    if (run !== context || !alive) return
    accept(snapshot)
    const raw = localStorage.getItem(recoveryKey.value)
    if (raw) {
      const local = JSON.parse(raw) as {
        version: number
        document: TestdataDocument
      }
      if (local.document && Array.isArray(local.document.groups)) {
        document.value = local.document
        if (local.version !== snapshot.version) {
          version.value = local.version
          paused.value = true
          notify(t('testdataWorkspace.recoveryConflict'), 'error')
        } else notify(t('testdataWorkspace.recoveredLocal'), 'info')
      }
    }
    ready.value = true
    if (dirty.value && !paused.value) schedule()
  } catch (error) {
    if (run === context) loadError.value = getApiErrorMessage(error)
    notify(getApiErrorMessage(error), 'error')
  } finally {
    if (run === context) loading.value = false
  }
}
async function save(reason: string, publish = false): Promise<boolean> {
  clearTimeout(timer)
  if (publish) {
    const errors = validateDraft(document.value.groups)
    if (errors.length) {
      notify(errors.map((key) => t(key)).join('；'), 'error')
      return false
    }
  }
  while (pending) {
    if (!(await pending)) return false
  }
  if (!ready.value || uploading.value || !auth.user) return false
  if (!dirty.value && !publish) return true
  const run = context,
    session = resourceGeneration.value,
    target = slug.value,
    key = recoveryKey.value
  const snapshot = JSON.parse(
    JSON.stringify(document.value),
  ) as TestdataDocument
  const signature = workspaceSignature(snapshot)
  saving.value = true
  pending = (async () => {
    try {
      const payload = {
        ...(await prepareWorkspace(snapshot, target)),
        expectedVersion: version.value,
        reason,
      }
      // Prevent an in-flight upload from writing a draft after account/logout changes.
      if (run !== context || session !== resourceGeneration.value) return false
      const response = publish
        ? (await testdataWorkspaceApi.publish(target, payload)).draft
        : await testdataWorkspaceApi.save(target, payload)
      if (run !== context || session !== resourceGeneration.value) return false
      version.value = response.version
      saved.value = signature
      paused.value = false
      if (workspaceSignature(document.value) === signature)
        localStorage.removeItem(key)
      else persistRecovery()
      if (publish) notify(t('testdataWorkspace.published'), 'success')
      return true
    } catch (error) {
      if (run === context) {
        paused.value = true
        persistRecovery()
        notify(getApiErrorMessage(error), 'error')
      }
      return false
    } finally {
      saving.value = false
    }
  })()
  const result = await pending
  pending = undefined
  return result
}
function schedule() {
  clearTimeout(timer)
  if (ready.value && dirty.value && !paused.value && !uploading.value)
    timer = setTimeout(
      () => void save(t('testdataWorkspace.reasons.auto')),
      1200,
    )
}
watch(
  document,
  () => {
    if (!loading.value) {
      persistRecovery()
      schedule()
    }
  },
  { deep: true, flush: 'sync' },
)
watch(uploading, (value) => {
  if (!value) schedule()
})
async function manualSave(reason: string) {
  if (await save(reason)) notify(t('testdataWorkspace.saved'), 'success')
}
async function openHistory() {
  if (busy.value) return
  try {
    history.value = (await testdataWorkspaceApi.history(slug.value)).items
    for (const entry of history.value)
      restoreReasons.value[entry.version] = t(
        'testdataWorkspace.reasons.restore',
        { n: entry.version },
      )
    restoreDialog.value?.showModal()
  } catch (error) {
    notify(getApiErrorMessage(error), 'error')
  }
}
async function restore(entry: TestdataHistoryEntry, reason: string) {
  clearTimeout(timer)
  // Preserve pending edits as their own historical draft before restoring.
  if (
    dirty.value &&
    !paused.value &&
    !(await save(t('testdataWorkspace.reasons.beforeRestore')))
  )
    return
  saving.value = true
  try {
    if (paused.value)
      version.value = (await testdataWorkspaceApi.read(slug.value)).version
    const snapshot = await testdataWorkspaceApi.restore(
      slug.value,
      entry.version,
      version.value,
      reason,
    )
    loading.value = true
    accept(snapshot)
    localStorage.removeItem(recoveryKey.value)
    paused.value = false
    restoreDialog.value?.close()
    notify(t('testdataWorkspace.restored'), 'success')
  } catch (error) {
    notify(getApiErrorMessage(error), 'error')
  } finally {
    loading.value = false
    saving.value = false
  }
}
async function leave() {
  if (uploading.value) {
    notify(t('testdataWorkspace.waitUpload'), 'info')
    return false
  }
  if (pending) await pending
  return (
    !dirty.value ||
    !ready.value ||
    (await save(t('testdataWorkspace.reasons.leave')))
  )
}
onBeforeRouteLeave(leave)
onBeforeRouteUpdate(async () => {
  if (!(await leave())) return false
})
function beforeUnload(event: BeforeUnloadEvent) {
  if (!dirty.value && !uploading.value) return
  persistRecovery()
  // Browsers cannot await CAPTCHA/network on unload. Block accidental loss and keep a scoped recovery copy.
  event.preventDefault()
  event.returnValue = ''
}
function hidden() {
  if (globalThis.document.visibilityState === 'hidden') {
    persistRecovery()
    if (dirty.value && !paused.value)
      void save(t('testdataWorkspace.reasons.leave'))
  }
}
watch(
  resourceGeneration,
  () => {
    context++
    clearTimeout(timer)
    ready.value = false
    paused.value = true
    document.value = emptyWorkspace()
    saved.value = workspaceSignature(document.value)
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i)
      if (key?.startsWith('oj.testdata-draft:')) localStorage.removeItem(key)
    }
  },
  { flush: 'sync' },
)
watch(slug, load)
onMounted(() => {
  void load()
  window.addEventListener('beforeunload', beforeUnload)
  globalThis.document.addEventListener('visibilitychange', hidden)
})
onBeforeUnmount(() => {
  alive = false
  context++
  clearTimeout(timer)
  window.removeEventListener('beforeunload', beforeUnload)
  globalThis.document.removeEventListener('visibilitychange', hidden)
})
</script>
<template>
  <section class="page">
    <RouterLink
      class="back-link"
      :to="domainPath(`/problems/${slug}`)"
    >
      ← {{ $t('problem.detail') }}
    </RouterLink>
    <div class="page-heading">
      <div>
        <h1>{{ slug }} · {{ $t('testdata.title') }}</h1>
        <p class="muted">
          {{
            saving
              ? $t('testdataWorkspace.saving')
              : dirty
                ? $t('testdataWorkspace.unsaved')
                : $t('testdataWorkspace.saved')
          }}
          <span v-if="version">· #{{ version }}</span>
        </p>
      </div>
      <div class="button-row">
        <ReasonAction
          :action-label="$t('testdataWorkspace.save')"
          :auto-reason="$t('testdataWorkspace.reasons.manual')"
          button-class="secondary"
          :disabled="busy"
          @run="manualSave"
        />
        <button
          type="button"
          class="secondary"
          :disabled="busy"
          @click="openHistory"
        >
          {{ $t('testdataWorkspace.restore') }}
        </button>
        <ReasonAction
          :action-label="$t('testdataWorkspace.publish')"
          :auto-reason="$t('testdataWorkspace.reasons.publish')"
          :disabled="busy"
          @run="(reason) => save(reason, true)"
        />
      </div>
    </div>
    <p
      v-if="loadError"
      class="card"
      role="alert"
    >
      {{ loadError }}
      <button
        type="button"
        @click="load"
      >
        {{ $t('common.retry') }}
      </button>
    </p>
    <p
      v-else-if="loading"
      class="card"
    >
      {{ $t('common.loading') }}
    </p>
    <template v-else-if="ready">
      <p
        v-if="paused"
        class="card"
        role="status"
      >
        {{ $t('testdataWorkspace.savePaused') }}
      </p>
      <TestdataWorkspaceEditor
        v-model="document"
        :slug="slug"
        @busy="uploading = $event"
      />
    </template>
    <dialog
      ref="restoreDialog"
      class="restore-dialog"
    >
      <h2>{{ $t('testdataWorkspace.restore') }}</h2>
      <p v-if="!history.length">
        {{ $t('common.empty') }}
      </p>
      <div
        v-for="entry in history"
        :key="entry.version"
        class="history-row"
      >
        <span>#{{ entry.version }} · {{ new Date(entry.updatedAt).toLocaleString()
        }}<br>{{ entry.reason }}</span>
        <label>{{ $t('problemEditor.reason')
        }}<input
          v-model="restoreReasons[entry.version]"
          maxlength="2048"
        ></label>
        <button
          type="button"
          :disabled="saving || !restoreReasons[entry.version]?.trim()"
          @click="restore(entry, restoreReasons[entry.version].trim())"
        >
          {{ $t('common.restore') }}
        </button>
      </div>
      <button
        type="button"
        @click="restoreDialog?.close()"
      >
        {{ $t('common.cancel') }}
      </button>
    </dialog>
  </section>
</template>
<style scoped>
.restore-dialog {
  width: min(720px, 94vw);
  max-height: 80vh;
  overflow: auto;
  padding: 24px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface, #fff);
  color: var(--text, #222);
}
.restore-dialog::backdrop {
  background: #0007;
}
.history-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 16px;
  padding: 12px 0;
  border-bottom: 1px solid #8883;
}
</style>
