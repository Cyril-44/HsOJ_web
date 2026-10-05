<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { problemApi } from '../api'
import type {
  GrantEffect,
  GrantSubjectKind,
  ProblemGrant,
  ProblemGrantInput,
  ProblemGrantPermission,
} from '../types'
import { getApiErrorMessage } from '../../../shared/api/http'
import { notify } from '../../../shared/notifications/notifications'
import { useUserNames } from '../../../shared/user-names/useUserNames'
import UserPicker, { type PickedUser } from '../../user/UserPicker.vue'

/**
 * 题目「用户权限」面板（编辑页选项卡；重构自原 ProblemGrantsPage）：
 * - 授权表格：主体显示名（惰性解析，失败回落 UUID）+ kind/权限/生效/过期；
 * - 添加/批量授权：UserPicker 搜索多选用户 → 一次为每个用户创建同参数
 *   grant（循环 POST，失败汇总）；team 等高级主体折叠进「高级」手填；
 * - 批量撤销：表格多选 + 共享 reason → 逐条 DELETE。
 */
const props = defineProps<{ slug: string }>()
const { t } = useI18n()

const grants = ref<ProblemGrant[]>([])
const isLoading = ref(true)
const isActing = ref(false)
const errorMessage = ref('')
const { names: userNames, resolve: resolveUserName } = useUserNames()

/* ── 添加/批量授权 ── */
const picked = ref<PickedUser[]>([])
const permission = ref<ProblemGrantPermission>('view')
const effect = ref<GrantEffect>('allow')
const expiresAt = ref('')
const reason = ref('')
const advancedOpen = ref(false)
const subjectKind = ref<GrantSubjectKind>('user')
const subjectId = ref('')

/* ── 编辑单条 ── */
const editingId = ref('')

/* ── 批量撤销 ── */
const selectedIds = ref<Set<string>>(new Set())
const deleteReason = ref('')

const selectedGrants = computed(() =>
  grants.value.filter((grant) => selectedIds.value.has(grant.id)),
)

async function load() {
  isLoading.value = true
  errorMessage.value = ''
  try {
    grants.value = (await problemApi.grants(props.slug)).items
    resolveNames()
  } catch (error) {
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    isLoading.value = false
  }
}

/** 主体显示名解析：用户类型经共享缓存惰性解析（响应式，落地即刷新）。 */
function resolveNames() {
  for (const grant of grants.value) {
    if (grant.subjectKind === 'user') resolveUserName(grant.subjectId)
  }
}

function subjectLabel(grant: ProblemGrant): string {
  if (grant.subjectKind === 'user') {
    return userNames.value.get(grant.subjectId) || grant.subjectId
  }
  return `${grant.subjectKind}:${grant.subjectId}`
}

function grantInput(subjectIdValue: string): ProblemGrantInput | null {
  if (!reason.value.trim()) {
    errorMessage.value = t('grants.inputRequired')
    return null
  }
  return {
    subjectKind: 'user',
    subjectId: subjectIdValue,
    permission: permission.value,
    effect: effect.value,
    reason: reason.value.trim(),
    expiresAt: expiresAt.value ? new Date(expiresAt.value).toISOString() : null,
  }
}

async function saveGrants() {
  if (isActing.value) return
  const targets =
    picked.value.length > 0
      ? picked.value.map((user) => user.id)
      : [subjectId.value.trim()]
  if (targets.length === 0 || targets.some((id) => !id)) {
    errorMessage.value = t('grants.inputRequired')
    return
  }
  if (advancedOpen.value && subjectKind.value !== 'user') {
    errorMessage.value = t('grants.batchUserOnly')
    return
  }
  isActing.value = true
  errorMessage.value = ''
  let failures = 0
  try {
    for (const id of targets) {
      const input = grantInput(id)
      if (!input) break
      try {
        if (editingId.value)
          await problemApi.updateGrant(props.slug, editingId.value, input)
        else await problemApi.addGrant(props.slug, input)
      } catch {
        failures++
      }
    }
    await load()
    if (failures > 0) notify(t('grants.batchFailed', { count: failures }), 'error')
    else
      notify(
        editingId.value
          ? t('grants.updated')
          : t('grants.batchCreated', { count: targets.length - (failures ? failures : 0) }),
        'success',
      )
    resetForm()
  } finally {
    isActing.value = false
  }
}

function editGrant(grant: ProblemGrant) {
  editingId.value = grant.id
  permission.value = grant.permission
  effect.value = grant.effect
  expiresAt.value = grant.expiresAt
    ? new Date(grant.expiresAt).toISOString().slice(0, 16)
    : ''
  picked.value = grant.subjectKind === 'user'
    ? [{ id: grant.subjectId, displayName: userNames.value.get(grant.subjectId) || grant.subjectId }]
    : []
  advancedOpen.value = grant.subjectKind !== 'user'
  subjectKind.value = grant.subjectKind
  subjectId.value = grant.subjectId
  reason.value = ''
}

function resetForm() {
  editingId.value = ''
  picked.value = []
  subjectId.value = ''
  reason.value = ''
  expiresAt.value = ''
  advancedOpen.value = false
}

function toggleSelect(grant: ProblemGrant) {
  const next = new Set(selectedIds.value)
  if (next.has(grant.id)) next.delete(grant.id)
  else next.add(grant.id)
  selectedIds.value = next
}

async function removeSelected() {
  if (isActing.value || selectedGrants.value.length === 0) return
  if (!deleteReason.value.trim()) {
    errorMessage.value = t('grants.deleteReasonRequired')
    return
  }
  isActing.value = true
  errorMessage.value = ''
  let failures = 0
  try {
    for (const grant of selectedGrants.value) {
      try {
        await problemApi.deleteGrant(props.slug, grant.id, {
          reason: deleteReason.value.trim(),
        })
      } catch {
        failures++
      }
    }
    selectedIds.value = new Set()
    await load()
    if (failures > 0) notify(t('grants.batchFailed', { count: failures }), 'error')
    else notify(t('grants.deleted'), 'success')
  } finally {
    isActing.value = false
  }
}

watch(
  () => props.slug,
  () => void load(),
)
onMounted(load)
defineExpose({ reload: load })
</script>

<template>
  <section class="problem-grants-panel">
    <!-- 添加 / 批量授权 -->
    <form
      class="card grants-form"
      @submit.prevent="saveGrants"
    >
      <h3>{{ editingId ? $t('grants.update') : $t('grants.create') }}</h3>
      <UserPicker v-model="picked" />
      <button
        type="button"
        class="link-button"
        @click="advancedOpen = !advancedOpen"
      >
        {{ advancedOpen ? '▾' : '▸' }}
        {{ $t('grants.advanced') }}
      </button>
      <template v-if="advancedOpen">
        <div class="grants-grid">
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
              pattern="[0-9a-fA-F-]{36}"
              placeholder="UUID"
            >
          </label>
        </div>
      </template>
      <div class="grants-grid">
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
      </div>
      <div class="button-row">
        <button
          class="primary"
          type="submit"
          :disabled="isActing"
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

    <!-- 授权列表 -->
    <div
      v-if="isLoading"
      class="muted"
    >
      {{ $t('common.loading') }}
    </div>
    <div
      v-else
      class="card grants-table"
    >
      <div class="grants-toolbar">
        <span class="muted">
          {{ $t('grants.selectedCount', { count: selectedGrants.length }) }}
        </span>
        <label class="grants-delete-reason">
          {{ $t('grants.deleteReason') }}
          <input
            v-model="deleteReason"
            maxlength="2048"
          >
        </label>
        <button
          class="danger"
          type="button"
          :disabled="isActing || selectedGrants.length === 0"
          @click="removeSelected"
        >
          {{ $t('grants.batchDelete', { count: selectedGrants.length }) }}
        </button>
      </div>
      <div class="grants-row grants-row--head">
        <span />
        <span>{{ $t('grants.subject') }}</span>
        <span>{{ $t('grants.permission') }}</span>
        <span>{{ $t('grants.effect') }}</span>
        <span>{{ $t('grants.expires') }}</span>
        <span />
      </div>
      <div
        v-for="grant in grants"
        :key="grant.id"
        class="grants-row"
        :class="{ 'grants-row--selected': selectedIds.has(grant.id) }"
      >
        <input
          type="checkbox"
          :checked="selectedIds.has(grant.id)"
          @change="toggleSelect(grant)"
        >
        <span
          class="grants-subject"
          :title="grant.subjectKind === 'user' ? grant.subjectId : ''"
        >{{ subjectLabel(grant) }}</span>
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
      </div>
      <p
        v-if="grants.length === 0"
        class="muted"
      >
        {{ $t('grants.empty') }}
      </p>
    </div>
  </section>
</template>

<style scoped>
.problem-grants-panel {
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
}
.grants-form {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.link-button {
  align-self: flex-start;
  border: none;
  background: none;
  color: var(--primary);
  cursor: pointer;
  padding: 0;
  font-size: 13px;
}
.grants-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
  gap: 10px;
}
.grants-grid label {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 13px;
}
.grants-table {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.grants-toolbar {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  padding-bottom: 8px;
  border-bottom: 1px solid var(--border);
}
.grants-delete-reason {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12.5px;
  flex: 1;
  min-width: 220px;
}
.grants-row {
  display: grid;
  grid-template-columns: 26px minmax(140px, 1.6fr) 70px 60px 150px 60px;
  gap: 8px;
  align-items: center;
  padding: 3px 6px;
  border-radius: 6px;
  font-size: 12.5px;
}
.grants-row--head {
  font-size: 11px;
  opacity: 0.65;
}
.grants-row:not(.grants-row--head):hover {
  background: var(--surface-muted, #8881);
}
.grants-row--selected {
  background: color-mix(in srgb, var(--primary, #2563eb) 20%, transparent);
}
.grants-subject {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
