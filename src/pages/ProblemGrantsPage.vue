<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { problemApi } from '../features/problem/api'
import type {
  GrantEffect,
  GrantSubjectKind,
  ProblemGrant,
  ProblemGrantInput,
  ProblemGrantPermission,
} from '../features/problem/types'
import { getApiErrorMessage } from '../shared/api/http'
import { useDomain } from '../shared/domain/useDomain'

const route = useRoute()
const { t } = useI18n()
const { domainPath } = useDomain()
const slug = computed(() => String(route.params.slug ?? ''))
const grants = ref<ProblemGrant[]>([])
const subjectKind = ref<GrantSubjectKind>('user')
const subjectId = ref('')
const permission = ref<ProblemGrantPermission>('view')
const effect = ref<GrantEffect>('allow')
const expiresAt = ref('')
const reason = ref('')
const editingId = ref('')
const deleteReason = ref('')
const isLoading = ref(true)
const isacting = ref(false)
const errorMessage = ref('')
const actionMessage = ref('')

function payload(): ProblemGrantInput | null {
  if (!subjectId.value.trim() || !reason.value.trim()) {
    errorMessage.value = t('grants.inputRequired')
    return null
  }
  return {
    subjectKind: subjectKind.value,
    subjectId: subjectId.value.trim(),
    permission: permission.value,
    effect: effect.value,
    reason: reason.value.trim(),
    expiresAt: expiresAt.value ? new Date(expiresAt.value).toISOString() : null,
  }
}

async function loadGrants() {
  grants.value = (await problemApi.grants(slug.value)).items
}

async function run(action: () => Promise<void>, success: string) {
  isacting.value = true
  actionMessage.value = ''
  errorMessage.value = ''
  try {
    await action()
    await loadGrants()
    actionMessage.value = success
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    isacting.value = false
  }
}

function saveGrant() {
  const input = payload()
  if (!input) return
  void run(
    async () => {
      if (editingId.value)
        await problemApi.updateGrant(slug.value, editingId.value, input)
      else await problemApi.addGrant(slug.value, input)
    },
    editingId.value ? t('grants.updated') : t('grants.created'),
  )
}

function editGrant(grant: ProblemGrant) {
  editingId.value = grant.id
  subjectKind.value = grant.subjectKind
  subjectId.value = grant.subjectId
  permission.value = grant.permission
  effect.value = grant.effect
  expiresAt.value = grant.expiresAt
    ? new Date(grant.expiresAt).toISOString().slice(0, 16)
    : ''
}

function resetForm() {
  editingId.value = ''
  subjectId.value = ''
  reason.value = ''
  expiresAt.value = ''
}

function removeGrant(grant: ProblemGrant) {
  if (!deleteReason.value.trim()) {
    errorMessage.value = t('grants.deleteReasonRequired')
    return
  }
  void run(async () => {
    await problemApi.deleteGrant(slug.value, grant.id, {
      reason: deleteReason.value.trim(),
    })
    if (editingId.value === grant.id) resetForm()
  }, t('grants.deleted'))
}

async function load() {
  isLoading.value = true
  errorMessage.value = ''
  try {
    await loadGrants()
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    isLoading.value = false
  }
}

watch(slug, load)
onMounted(load)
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
        <p class="eyebrow">
          {{ $t('problem.grants') }}
        </p>
        <h1>{{ slug }} · {{ $t('grants.title') }}</h1>
      </div>
    </div>
    <p
      v-if="errorMessage"
      class="error-message card"
    >
      {{ errorMessage }}
    </p>
    <p
      v-if="actionMessage"
      class="success-message card"
    >
      {{ actionMessage }}
    </p>

    <form
      class="card form-grid"
      @submit.prevent="saveGrant"
    >
      <h2 class="span-2">
        {{ editingId ? $t('grants.update') : $t('grants.create') }}
      </h2>
      <label>
        {{ $t('grants.subjectKind') }}
        <select v-model="subjectKind">
          <option value="user">user</option>
          <option value="team">team</option>
          <option value="workspace_role">workspace_role</option>
          <option value="system_role">system_role</option>
        </select>
      </label>
      <label>
        {{ $t('grants.subjectId') }}
        <input
          v-model="subjectId"
          required
          pattern="[0-9a-fA-F-]{36}"
        >
      </label>
      <label>
        {{ $t('grants.permission') }}
        <select v-model="permission">
          <option value="view">view</option>
          <option value="edit">edit</option>
          <option value="manage">manage</option>
        </select>
      </label>
      <label>
        {{ $t('grants.effect') }}
        <select v-model="effect">
          <option value="allow">allow</option>
          <option value="deny">deny</option>
        </select>
      </label>
      <label>
        {{ $t('grants.expiresAt') }}
        <input
          v-model="expiresAt"
          type="datetime-local"
        >
      </label>
      <label>
        {{ $t('grants.reason') }}
        <input
          v-model="reason"
          maxlength="2048"
          required
        >
      </label>
      <div class="button-row span-2">
        <button
          class="primary"
          type="submit"
          :disabled="isacting"
        >
          {{ $t('common.save') }}
        </button>
        <button
          class="secondary"
          type="button"
          @click="resetForm"
        >
          {{ $t('grants.createMode') }}
        </button>
      </div>
    </form>

    <div class="card">
      <label>
        {{ $t('grants.deleteReason') }}
        <input
          v-model="deleteReason"
          maxlength="2048"
        >
      </label>
    </div>

    <div
      v-if="isLoading"
      class="card status-card"
    >
      {{ $t('common.loading') }}
    </div>
    <div
      v-else
      class="card data-table"
    >
      <div class="data-row data-head grant-grid">
        <span>{{ $t('grants.subject') }}</span>
        <span>{{ $t('grants.permission') }}</span>
        <span>{{ $t('grants.effect') }}</span>
        <span>{{ $t('grants.expires') }}</span>
        <span />
        <span />
      </div>
      <div
        v-for="grant in grants"
        :key="grant.id"
        class="data-row grant-grid"
      >
        <span>{{ grant.subjectKind }}<br><span class="mono table-note">{{
          grant.subjectId
        }}</span></span>
        <span>{{ grant.permission }}</span>
        <span>{{ grant.effect }}</span>
        <span>{{
          grant.expiresAt ? new Date(grant.expiresAt).toLocaleString() : '—'
        }}</span>
        <button
          class="small-button"
          type="button"
          @click="editGrant(grant)"
        >
          {{ $t('grants.edit') }}
        </button>
        <button
          class="small-button danger"
          type="button"
          :disabled="isacting"
          @click="removeGrant(grant)"
        >
          {{ $t('grants.delete') }}
        </button>
      </div>
    </div>
  </section>
</template>
