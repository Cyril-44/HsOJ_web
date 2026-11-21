<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
import { teamApi, type TeamProfileRevision } from './api'
import type { TeamProfile } from './types'
import { getApiErrorMessage } from '../../shared/api/http'
import { useNotificationMessage } from '../../shared/notifications/notifications'
import ReasonAction from '../../shared/components/ReasonAction.vue'

const props = defineProps<{ teamId: string; canRestore: boolean }>()
const emit = defineEmits<{ restored: [profile: TeamProfile] }>()
const dialog = ref<HTMLDialogElement>()
const revisions = ref<TeamProfileRevision[]>([])
const selected = ref<TeamProfileRevision>()
const loading = ref(false)
const error = useNotificationMessage('error')
let generation = 0

async function load() {
  const run = ++generation
  loading.value = true
  error.value = ''
  try {
    const result = await teamApi.profileHistory(props.teamId)
    if (run === generation) {
      revisions.value = result.items
      const latest = result.items[0]
      selected.value = latest
      if (latest) {
        const detail = await teamApi.profileHistoryDetail(props.teamId, latest.id)
        if (run === generation) selected.value = detail
      }
    }
  } catch (cause) {
    if (run === generation) error.value = getApiErrorMessage(cause)
  } finally {
    if (run === generation) loading.value = false
  }
}

function show() {
  dialog.value?.showModal()
  void load()
}

async function selectRevision(revision: TeamProfileRevision) {
  selected.value = revision
  try {
    selected.value = await teamApi.profileHistoryDetail(props.teamId, revision.id)
  } catch (cause) {
    error.value = getApiErrorMessage(cause)
  }
}

async function restore(reason: string) {
  if (!selected.value) return
  loading.value = true
  error.value = ''
  try {
    await teamApi.restoreProfileHistory(props.teamId, selected.value.id, reason)
    const profile = await teamApi.profile(props.teamId)
    emit('restored', profile)
    await load()
  } catch (cause) {
    error.value = getApiErrorMessage(cause)
  } finally {
    loading.value = false
  }
}

onBeforeUnmount(() => {
  generation++
  dialog.value?.close()
})
defineExpose({ show })
</script>

<template>
  <dialog ref="dialog" class="team-history-dialog" aria-labelledby="team-history-title">
    <section class="team-history">
      <header class="team-history-heading">
        <h2 id="team-history-title">{{ $t('contentHistory.title') }}</h2>
        <button class="secondary" type="button" @click="dialog?.close()">{{ $t('common.close') }}</button>
      </header>
      <p v-if="error" class="error-message" role="alert">{{ error }}</p>
      <p v-if="loading" class="muted" role="status">{{ $t('common.loading') }}</p>
      <div v-else class="team-history-content">
        <nav class="team-history-list" :aria-label="$t('contentHistory.title')">
          <button
            v-for="revision in revisions"
            :key="revision.id"
            type="button"
            :aria-pressed="selected?.id === revision.id"
            @click="selectRevision(revision)"
          >
            #{{ revision.revision }} · {{ new Date(revision.createdAt).toLocaleString() }}
          </button>
          <p v-if="!revisions.length" class="muted">{{ $t('common.empty') }}</p>
        </nav>
        <article v-if="selected?.profile" class="team-history-preview">
          <h3>{{ selected.profile.name }}</h3>
          <p v-if="selected.profile.description">{{ selected.profile.description }}</p>
          <p class="muted">{{ selected.reason }}</p>
          <ReasonAction
            v-if="canRestore"
            :action-label="$t('contentHistory.restoreReason', { revisionNo: selected.revision })"
            :auto-reason="$t('contentHistory.restoreReason', { revisionNo: selected.revision })"
            @run="restore"
          />
        </article>
      </div>
    </section>
  </dialog>
</template>

<style scoped>
.team-history-dialog {
  width: min(900px, calc(100vw - 32px));
  max-height: calc(100dvh - 48px);
  padding: 0;
  border: 1px solid var(--border);
  border-radius: 12px;
  color: var(--text);
  background: var(--surface);
}
.team-history-dialog::backdrop { background: rgb(0 0 0 / 60%); }
.team-history { padding: 20px; }
.team-history-heading { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.team-history-heading h2 { margin: 0; }
.team-history-content { display: grid; grid-template-columns: minmax(190px, 0.35fr) minmax(0, 1fr); gap: 18px; margin-top: 16px; }
.team-history-list { display: grid; align-content: start; gap: 6px; max-height: 55dvh; overflow: auto; }
.team-history-list button { text-align: left; padding: 8px; border: 1px solid var(--border); border-radius: 6px; background: var(--surface-raised); color: inherit; }
.team-history-list button[aria-pressed='true'] { border-color: #4c6ef5; }
.team-history-preview { min-width: 0; }
@media (max-width: 600px) { .team-history-content { grid-template-columns: minmax(0, 1fr); } }
</style>
