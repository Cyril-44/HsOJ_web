<script setup lang="ts">
import {
  notify,
  useNotificationMessage,
} from '../../../shared/notifications/notifications'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { NAlert, NButton, NCard, NSelect, NInput, NModal, NTag } from 'naive-ui'
import { adminApi } from '../api'
import type {
  BatchPermissionsResult,
  PermissionTarget,
  PermissionOverrideCode,
} from '../types'
import {
  buildPermissionUpdate,
  type PermissionDraft,
} from '../../../shared/domain/permission'
import {
  PERMISSION_GROUPS,
  outranks,
  permissionCodeLabelKey,
  roleLabelKey,
} from '../../../shared/domain/role-catalog'
import type {
  PermissionRole,
  PermissionCode,
} from '../../../shared/domain/types'
import { useTeamStore } from '../../../shared/domain/stores/team'
import { getApiErrorMessage } from '../../../shared/api/http'
import ReasonAction from '../../../shared/components/ReasonAction.vue'
import { ADMIN_CAPABILITY_ITEMS, type AdminCapability } from '../capabilities'

export type PermissionTargetRow = {
  userId: string
  displayName: string
  role: PermissionRole
  allowPermissions?: PermissionCode[]
  denyPermissions?: PermissionCode[]
  adminPermissions?: AdminCapability[]
  adminDenyPermissions?: AdminCapability[]
  defaultPermissions?: PermissionCode[]
  isActive?: boolean
  siteRole?: 'user' | 'moderator' | 'admin'
}

const props = withDefaults(
  defineProps<{
    show: boolean
    targets: PermissionTargetRow[]
    permissionTarget: PermissionTarget
    currentRole: PermissionRole
    preset?: 'shutdown-discussion' | 'reset-default'
  }>(),
  { preset: undefined },
)

const emit = defineEmits<{
  'update:show': [value: boolean]
  applied: [result: BatchPermissionsResult]
}>()

const { t } = useI18n()
const teamStore = useTeamStore()

const draft = ref<PermissionDraft>({})
const adminDraft = ref<
  Partial<Record<AdminCapability, 'inherit' | 'allow' | 'deny'>>
>({})
const search = ref('')
const isSubmitting = ref(false)
const dialogError = useNotificationMessage('error')
const allCodes = PERMISSION_GROUPS.flatMap((group) => group.codes)
function defaultStateLabel(code: PermissionCode): string {
  if (props.targets.some((row) => !row.defaultPermissions)) {
    return t('workspaceUpdates.defaultUnknown')
  }
  const states = props.targets.map((row) =>
    row.defaultPermissions?.includes(code) ? 'allow' : 'deny',
  )
  const first = states[0]
  if (!states.every((state) => state === first)) {
    return t('workspaceUpdates.defaultMixed')
  }
  return t(
    first === 'allow'
      ? 'workspaceUpdates.defaultAllow'
      : 'workspaceUpdates.defaultDeny',
  )
}
const options = (code: PermissionCode) => [
  { value: 'unchanged', label: t('workspaceUpdates.unchanged') },
  { value: 'inherit', label: defaultStateLabel(code) },
  { value: 'allow', label: t('permissions.allow') },
  { value: 'deny', label: t('permissions.deny') },
]
const adminOptions = computed(() => [
  { value: 'unchanged', label: t('workspaceUpdates.unchanged') },
  { value: 'inherit', label: t('adminCapabilities.clear') },
  { value: 'allow', label: t('permissions.allow') },
  { value: 'deny', label: t('permissions.deny') },
])
const visibleGroups = computed(() =>
  PERMISSION_GROUPS.map((group) => ({
    ...group,
    codes: group.codes.filter((code) =>
      `${code} ${t(permissionCodeLabelKey(code))}`
        .toLowerCase()
        .includes(search.value.toLowerCase()),
    ),
  })).filter((group) => group.codes.length),
)
const showAdminPermissions = computed(
  () =>
    props.permissionTarget.kind === 'site' &&
    props.currentRole === 'super_admin' &&
    props.targets.length > 0 &&
    props.targets.every((row) =>
      row.siteRole ? row.siteRole === 'moderator' : row.role === 'admin',
    ),
)
watch(
  () => props.show,
  (open) => {
    if (!open) return
    draft.value = {}
    adminDraft.value = {}
    search.value = ''
    dialogError.value = ''
    if (props.preset === 'shutdown-discussion') applyPresetShutdown()
    if (props.preset === 'reset-default') applyPresetReset()
  },
)
function applyPresetShutdown() {
  draft.value = {
    ...draft.value,
    'discussion.create': 'deny',
    'discussion.reply': 'deny',
  }
}
function applyPresetReset() {
  draft.value = Object.fromEntries(allCodes.map((code) => [code, 'inherit']))
  adminDraft.value = showAdminPermissions.value
    ? Object.fromEntries(
        ADMIN_CAPABILITY_ITEMS.map(({ code }) => [code, 'inherit']),
      )
    : {}
}
function stateOf(code: PermissionCode): string {
  return draft.value[code] ?? 'unchanged'
}
function setState(code: PermissionCode, value: string) {
  const next = { ...draft.value }
  if (value === 'unchanged') delete next[code]
  else next[code] = value as 'inherit' | 'allow' | 'deny'
  draft.value = next
}
function currentState(code: PermissionCode) {
  if (!props.targets.length) return t('workspaceUpdates.currentUnknown')
  const states = props.targets.map((row) => {
    if (row.isActive === false || row.denyPermissions?.includes(code))
      return 'deny'
    if (row.allowPermissions?.includes(code)) return 'allow'
    if (!row.defaultPermissions) return 'unknown'
    return row.defaultPermissions.includes(code) ? 'allow' : 'deny'
  })
  const state = states[0]
  if (states.includes('unknown')) return t('workspaceUpdates.currentUnknown')
  return states.every((value) => value === state)
    ? t(`permissions.${state}`)
    : t('workspaceUpdates.mixed')
}
function adminCurrentState(code: AdminCapability): string {
  const states = props.targets.map((row) =>
    row.adminPermissions?.includes(code) ? 'allow' : 'deny',
  )
  return states.every((state) => state === states[0])
    ? t(`permissions.${states[0]}`)
    : t('workspaceUpdates.mixed')
}
function setAdminState(code: AdminCapability, value: string) {
  const next = { ...adminDraft.value }
  if (value === 'unchanged') delete next[code]
  else next[code] = value as 'inherit' | 'allow' | 'deny'
  adminDraft.value = next
}
function currentDraft(): PermissionDraft {
  return draft.value
}

const pendingUpdates = computed(() => {
  const draft = currentDraft()
  return props.targets.map((row) => {
    const update = buildPermissionUpdate(row.userId, draft, {
      allow: row.allowPermissions,
      deny: row.denyPermissions,
    })
    const result = {
      ...update,
      allow: [...update.allow] as PermissionOverrideCode[],
      deny: [...update.deny] as PermissionOverrideCode[],
      clear: [...update.clear] as PermissionOverrideCode[],
    }
    if (showAdminPermissions.value) {
      for (const [rawCode, value] of Object.entries(adminDraft.value)) {
        const code = rawCode as AdminCapability
        const allowed = row.adminPermissions?.includes(code) ?? false
        const denied = row.adminDenyPermissions?.includes(code) ?? false
        if (value === 'inherit') {
          if (allowed || denied) result.clear.push(code)
        } else if (value === 'allow') {
          if (!allowed || denied) result.allow.push(code)
        } else if (value === 'deny') {
          if (allowed || !denied) result.deny.push(code)
        }
      }
    }
    return result
  })
})
const hasAnyChange = computed(() =>
  pendingUpdates.value.some(
    (update) =>
      update.allow.length > 0 ||
      update.deny.length > 0 ||
      update.clear.length > 0,
  ),
)

const canSubmit = computed(
  () => !isSubmitting.value && canManageTargets.value && hasAnyChange.value,
)

async function submitChanges(reason: string) {
  if (!canSubmit.value) return
  isSubmitting.value = true
  dialogError.value = ''
  try {
    const result = await adminApi.batchUpdatePermissions(
      props.permissionTarget,
      {
        updates: pendingUpdates.value,
        reason: reason.trim(),
      },
    )
    notify(
      t('permissions.dialog.applied', { count: result.items.length }),
      'success',
    )
    for (const item of result.items) {
      if (props.permissionTarget.kind === 'team') {
        teamStore.patchMembershipOverrides(
          props.permissionTarget.teamId,
          item.userId,
          item.allowPermissions,
          item.denyPermissions,
        )
      }
    }
    emit('applied', result)
  } catch (error: unknown) {
    dialogError.value = getApiErrorMessage(error)
  } finally {
    isSubmitting.value = false
  }
}

function roleTagType(
  role: PermissionRole,
): 'warning' | 'error' | 'info' | 'default' {
  if (role === 'owner') return 'warning'
  if (role === 'super_admin') return 'error'
  if (role === 'admin') return 'info'
  return 'default'
}

/** 对外暴露：当前操作者是否可管理目标行（严格高于目标且非自己）。 */
const canManageTargets = computed(() =>
  props.targets.every(
    (row) =>
      row.isActive !== false &&
      outranks(props.currentRole, row.role) &&
      row.role !== 'owner',
  ),
)
</script>

<template>
  <NModal
    :show="show"
    preset="card"
    class="permission-dialog"
    :title="t('permissions.dialog.title', { count: targets.length })"
    :style="{ width: 'min(800px, calc(100vw - 32px))' }"
    :mask-closable="!isSubmitting"
    :close-on-esc="!isSubmitting"
    :content-style="{
      maxHeight: '55vh',
      overflowY: 'auto',
      paddingRight: '12px',
    }"
    @update:show="(value: boolean) => emit('update:show', value)"
  >
    <!-- 目标用户清单 -->
    <div class="permission-targets">
      <NTag
        v-for="row in targets"
        :key="row.userId"
        size="small"
        :type="roleTagType(row.role)"
        :bordered="false"
      >
        {{ row.displayName }} ·
        {{
          row.siteRole
            ? t(`adminUsers.roles.${row.siteRole}`)
            : t(roleLabelKey(row.role))
        }}
      </NTag>
    </div>

    <!-- 快捷 Preset -->
    <div class="permission-presets">
      <NButton size="tiny" @click="applyPresetShutdown">
        {{ t('permissions.preset.shutdownDiscussion') }}
      </NButton>
      <NButton size="tiny" @click="applyPresetReset">
        {{ t('permissions.preset.resetDefault') }}
      </NButton>
      <span class="muted">{{ t('workspaceUpdates.permissionHint') }}</span>
    </div>

    <!-- Only explicitly changed permission rows are included in the batch. -->
    <NInput
      v-model:value="search"
      :placeholder="t('workspaceUpdates.searchPermissions')"
      clearable
      class="permission-search"
    />
    <div class="permission-groups">
      <NCard
        v-for="group in visibleGroups"
        :key="group.key"
        size="small"
        :title="t(group.labelKey)"
        class="permission-group-card"
      >
        <div
          v-for="code in group.codes"
          :key="code"
          class="permission-item-row"
        >
          <span class="permission-item-name">
            {{ t(permissionCodeLabelKey(code)) }}
          </span>
          <span class="current-state">{{ currentState(code) }}</span>
          <NSelect
            :value="stateOf(code)"
            :options="options(code)"
            size="small"
            style="width: 160px"
            :disabled="isSubmitting"
            @update:value="(value) => setState(code, value)"
          />
        </div>
      </NCard>
    </div>
    <section v-if="showAdminPermissions" class="permission-group">
      <h3>{{ $t('adminCapabilities.title') }}</h3>
      <label
        v-for="item in ADMIN_CAPABILITY_ITEMS"
        :key="item.code"
        class="permission-row"
      >
        <span
          ><strong>{{ $t(item.label) }}</strong
          ><small class="current-state">{{
            adminCurrentState(item.code)
          }}</small></span
        >
        <NSelect
          :value="adminDraft[item.code] ?? 'unchanged'"
          :options="adminOptions"
          size="small"
          :disabled="isSubmitting"
          @update:value="(value: string) => setAdminState(item.code, value)"
        />
      </label>
    </section>

    <NAlert v-if="dialogError" type="error" class="permission-alert">
      {{ dialogError }}
    </NAlert>

    <template #footer>
      <div class="permission-dialog-footer">
        <ReasonAction
          :action-label="t('permissions.apply')"
          :auto-reason="t('permissions.apply')"
          button-class="primary"
          :disabled="!canSubmit || !canManageTargets"
          @run="submitChanges"
        />
        <NButton :disabled="isSubmitting" @click="emit('update:show', false)">
          {{ t('common.cancel') }}
        </NButton>
      </div>
    </template>
  </NModal>
</template>

<style scoped>
.permission-targets {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 10px;
}

.permission-presets {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 10px;
  font-size: 13px;
}

.permission-groups {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-bottom: 10px;
}

.permission-item-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 3px 2px;
  border-bottom: 1px dashed color-mix(in srgb, currentColor 8%, transparent);
}

.permission-item-row:last-child {
  border-bottom: none;
}

.permission-item-name {
  flex: 1;
  min-width: 0;
  font-size: 13px;
}

.permission-alert {
  margin-bottom: 10px;
}

/* 分组卡片压缩：小标题 + 紧凑内容边距。 */
.permission-group-card :deep(.n-card-header__main) {
  font-size: 13px;
  font-weight: 600;
}

.permission-group-card :deep(.n-card__content) {
  padding: 2px 14px 10px;
}

.permission-dialog-footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
.permission-search {
  margin-bottom: 12px;
}
.current-state {
  color: var(--muted);
  font-size: 12px;
  min-width: 55px;
  text-align: right;
}
</style>
