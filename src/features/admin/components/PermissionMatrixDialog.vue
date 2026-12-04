<script setup lang="ts">
import {
  notify,
  useNotificationMessage,
} from '../../../shared/notifications/notifications'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { NAlert, NButton, NCard, NInput, NModal, NTag } from 'naive-ui'
import { adminApi, siteAdminApi } from '../api'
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
import { useAuthStore } from '../../auth/stores/auth'
import { getApiErrorMessage } from '../../../shared/api/http'
import ReasonAction from '../../../shared/components/ReasonAction.vue'
import UserIdentity from '../../../shared/components/UserIdentity.vue'
import PermissionTriToggle, {
  type TriToggleDefaultEffective,
  type TriToggleValue,
} from './PermissionTriToggle.vue'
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
  tags?: string[]
}

const MAX_TAGS = 10
const MAX_TAG_RUNES = 32

const props = withDefaults(
  defineProps<{
    show: boolean
    targets: PermissionTargetRow[]
    permissionTarget: PermissionTarget
    currentRole: PermissionRole
    currentUserId?: string
    preset?: 'shutdown-discussion' | 'reset-default'
  }>(),
  { currentUserId: undefined, preset: undefined },
)

const emit = defineEmits<{
  'update:show': [value: boolean]
  applied: [result: BatchPermissionsResult]
}>()

const { t } = useI18n()
const teamStore = useTeamStore()
const authStore = useAuthStore()

const sliderState = ref<Partial<Record<PermissionCode, TriToggleValue>>>({})
const adminSliderState = ref<Partial<Record<AdminCapability, TriToggleValue>>>(
  {},
)
const forceResetOverrides = ref(false)
const initialTags = ref<string[]>([])
const editedTags = ref<string[]>([])
const tagInput = ref('')
const tagError = ref('')
const search = ref('')
const isSubmitting = ref(false)
const dialogError = useNotificationMessage('error')
const allCodes = PERMISSION_GROUPS.flatMap((group) => group.codes)
const siteViewCodes: readonly PermissionCode[] = [
  'problem.view_all',
  'contest.view_all',
]

/** 当前操作者是否可调整所选目标的权限（严格高于目标、非自己、非 owner）。 */
const canManageTargets = computed(
  () =>
    props.targets.length > 0 &&
    props.targets.every(
      (row) =>
        row.isActive !== false &&
        (!props.currentUserId || row.userId !== props.currentUserId) &&
        outranks(props.currentRole, row.role) &&
        row.role !== 'owner',
    ),
)

/** 平台管理员编辑单人站点行时，允许编辑该用户的全站自定义 Tag（含自己与同级管理员）。 */
const canEditTags = computed(
  () =>
    props.permissionTarget.kind === 'site' &&
    props.currentRole === 'super_admin' &&
    props.targets.length === 1 &&
    props.targets[0]?.isActive !== false,
)

function initialState(code: PermissionCode): TriToggleValue {
  if (!props.targets.length) return 'default'
  if (siteViewCodes.includes(code)) {
    const states = props.targets.map<Exclude<TriToggleValue, 'mixed'>>((row) => {
      if (row.denyPermissions?.includes(code)) return 'deny'
      if (row.allowPermissions?.includes(code)) return 'allow'
      return 'default'
    })
    return states.every((s) => s === states[0]) ? states[0] : 'mixed'
  }
  const states = props.targets.map<Exclude<TriToggleValue, 'mixed'>>((row) => {
    if (row.defaultPermissions) {
      const def = row.defaultPermissions.includes(code)
      if (row.denyPermissions?.includes(code)) return def ? 'deny' : 'default'
      if (row.allowPermissions?.includes(code)) return def ? 'default' : 'allow'
      return 'default'
    }
    if (row.denyPermissions?.includes(code)) return 'deny'
    if (row.allowPermissions?.includes(code)) return 'allow'
    return 'default'
  })
  return states.every((s) => s === states[0]) ? states[0] : 'mixed'
}

function initialAdminState(code: AdminCapability): TriToggleValue {
  if (!props.targets.length) return 'default'
  const states = props.targets.map<Exclude<TriToggleValue, 'mixed'>>((row) => {
    if (row.adminPermissions?.includes(code)) return 'allow'
    return 'default'
  })
  return states.every((s) => s === states[0]) ? states[0] : 'mixed'
}

function defaultEffectiveFor(code: PermissionCode): TriToggleDefaultEffective {
  if (siteViewCodes.includes(code)) return 'deny'
  if (!props.targets.length || props.targets.some((row) => !row.defaultPermissions)) {
    return 'unknown'
  }
  const states = props.targets.map((row) =>
    row.defaultPermissions?.includes(code) ? 'allow' : 'deny',
  )
  return states.every((state) => state === states[0]) ? states[0] : 'mixed'
}

const visibleGroups = computed(() =>
  PERMISSION_GROUPS.map((group) => ({
    ...group,
    codes: [
      ...group.codes,
      ...(showSiteViewPermissions.value && group.key === 'problem'
        ? ['problem.view_all' as PermissionCode]
        : []),
      ...(showSiteViewPermissions.value && group.key === 'contest'
        ? ['contest.view_all' as PermissionCode]
        : []),
    ].filter((code) =>
      `${code} ${t(permissionCodeLabelKey(code))}`
        .toLowerCase()
        .includes(search.value.toLowerCase()),
    ),
  })).filter((group) => group.codes.length),
)

const showAdminPermissions = computed(
  () =>
    canManageTargets.value &&
    props.permissionTarget.kind === 'site' &&
    props.currentRole === 'super_admin' &&
    props.targets.length > 0 &&
    props.targets.every((row) =>
      row.siteRole ? row.siteRole === 'moderator' : row.role === 'admin',
    ),
)
const showSiteViewPermissions = computed(
  () =>
    canManageTargets.value &&
    props.permissionTarget.kind === 'site' &&
    props.currentRole === 'super_admin' &&
    props.targets.every((row) =>
      row.siteRole
        ? row.siteRole === 'user' || row.siteRole === 'moderator'
        : row.role === 'member' || row.role === 'admin',
    ),
)
const sitePermissionCodes = computed(() =>
  showSiteViewPermissions.value ? siteViewCodes : [],
)

watch(
  () => props.show,
  (open) => {
    if (!open) return
    const nextPerm: Partial<Record<PermissionCode, TriToggleValue>> = {}
    for (const code of [...allCodes, ...sitePermissionCodes.value]) {
      nextPerm[code] = initialState(code)
    }
    const nextAdmin: Partial<Record<AdminCapability, TriToggleValue>> = {}
    for (const item of ADMIN_CAPABILITY_ITEMS) {
      nextAdmin[item.code] = initialAdminState(item.code)
    }
    sliderState.value = nextPerm
    adminSliderState.value = nextAdmin
    forceResetOverrides.value = false

    const currentTags = [...(props.targets[0]?.tags ?? [])]
    initialTags.value = currentTags
    editedTags.value = [...currentTags]
    tagInput.value = ''
    tagError.value = ''
    search.value = ''
    dialogError.value = ''

    if (canManageTargets.value) {
      if (props.preset === 'shutdown-discussion') applyPresetShutdown()
      if (props.preset === 'reset-default') applyPresetReset()
    }
  },
)

function applyPresetShutdown() {
  forceResetOverrides.value = false
  sliderState.value = {
    ...sliderState.value,
    'discussion.create':
      defaultEffectiveFor('discussion.create') === 'deny' ? 'default' : 'deny',
    'discussion.reply':
      defaultEffectiveFor('discussion.reply') === 'deny' ? 'default' : 'deny',
  }
}

function applyPresetReset() {
  forceResetOverrides.value = true
  sliderState.value = Object.fromEntries(
    [...allCodes, ...sitePermissionCodes.value].map((code) => [code, 'default']),
  ) as Partial<Record<PermissionCode, TriToggleValue>>
  if (showAdminPermissions.value) {
    adminSliderState.value = Object.fromEntries(
      ADMIN_CAPABILITY_ITEMS.map(({ code }) => [code, 'default']),
    ) as Partial<Record<AdminCapability, TriToggleValue>>
  }
}

function setState(code: PermissionCode, value: TriToggleValue) {
  forceResetOverrides.value = false
  sliderState.value = {
    ...sliderState.value,
    [code]: value,
  }
}

function setAdminState(code: AdminCapability, value: TriToggleValue) {
  forceResetOverrides.value = false
  adminSliderState.value = {
    ...adminSliderState.value,
    [code]: value,
  }
}

function addTag() {
  tagError.value = ''
  const value = tagInput.value.trim()
  if (!value) return
  if (Array.from(value).length > MAX_TAG_RUNES) {
    tagError.value = t('userTags.tooLong', { max: MAX_TAG_RUNES })
    return
  }
  if (editedTags.value.includes(value)) {
    tagInput.value = ''
    return
  }
  if (editedTags.value.length >= MAX_TAGS) {
    tagError.value = t('userTags.tooMany', { max: MAX_TAGS })
    return
  }
  editedTags.value = [...editedTags.value, value]
  tagInput.value = ''
}

function removeTag(tag: string) {
  tagError.value = ''
  editedTags.value = editedTags.value.filter((item) => item !== tag)
}

function draftForRow(row: PermissionTargetRow): PermissionDraft {
  const out: PermissionDraft = {}
  for (const code of [...allCodes, ...sitePermissionCodes.value]) {
    const val = sliderState.value[code]
    const init = initialState(code)
    if (!val || val === 'mixed') continue
    if (!forceResetOverrides.value && val === init) continue
    if (val === 'default') {
      out[code] = 'inherit'
      continue
    }
    if (row.defaultPermissions && !siteViewCodes.includes(code)) {
      const defAllow = row.defaultPermissions.includes(code)
      if ((val === 'allow' && defAllow) || (val === 'deny' && !defAllow)) {
        out[code] = 'inherit'
        continue
      }
    }
    out[code] = val
  }
  return out
}

const pendingUpdates = computed(() => {
  if (!canManageTargets.value) return []
  return props.targets.map((row) => {
    const update = buildPermissionUpdate(row.userId, draftForRow(row), {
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
      for (const item of ADMIN_CAPABILITY_ITEMS) {
        const val = adminSliderState.value[item.code]
        if (!val || val === 'mixed') continue
        if (!forceResetOverrides.value && val === initialAdminState(item.code)) {
          continue
        }
        const allowed = row.adminPermissions?.includes(item.code) ?? false
        const denied = row.adminDenyPermissions?.includes(item.code) ?? false
        if (val === 'default' || val === 'deny') {
          if (allowed || denied) result.clear.push(item.code)
        } else if (val === 'allow') {
          if (!allowed || denied) result.allow.push(item.code)
        }
      }
    }
    return result
  })
})

const permissionsChanged = computed(
  () =>
    canManageTargets.value &&
    pendingUpdates.value.some(
      (update) =>
        update.allow.length > 0 ||
        update.deny.length > 0 ||
        update.clear.length > 0,
    ),
)

const tagsChanged = computed(() => {
  if (!canEditTags.value) return false
  if (editedTags.value.length !== initialTags.value.length) return true
  return editedTags.value.some((tag, idx) => tag !== initialTags.value[idx])
})

const hasAnyChange = computed(
  () => permissionsChanged.value || tagsChanged.value,
)

const canSubmit = computed(
  () =>
    !isSubmitting.value &&
    (canManageTargets.value || canEditTags.value) &&
    hasAnyChange.value,
)

async function submitChanges(reason: string) {
  if (!canSubmit.value) return
  isSubmitting.value = true
  dialogError.value = ''
  const trimmedReason = reason.trim()
  try {
    let result: BatchPermissionsResult = { items: [] }
    if (permissionsChanged.value) {
      result = await adminApi.batchUpdatePermissions(props.permissionTarget, {
        updates: pendingUpdates.value,
        reason: trimmedReason,
      })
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
    }
    if (tagsChanged.value && props.targets[0]) {
      const targetUserId = props.targets[0].userId
      const saved = await siteAdminApi.setUserTags(
        targetUserId,
        editedTags.value,
        trimmedReason,
      )
      if (authStore.user?.id === targetUserId) {
        authStore.user.tags = saved.tags
      }
    }
    if (permissionsChanged.value) {
      notify(
        t('permissions.dialog.applied', { count: result.items.length }),
        'success',
      )
    } else {
      notify(t('userTags.saved'), 'success')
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
</script>

<template>
  <NModal
    :show="show"
    preset="card"
    class="permission-dialog"
    :title="t('permissions.dialog.title', { count: targets.length })"
    :style="{ width: 'min(820px, calc(100vw - 32px))' }"
    :mask-closable="!isSubmitting"
    :close-on-esc="!isSubmitting"
    :content-style="{
      maxHeight: '58vh',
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

    <!-- 用户 Tag 编辑（平台管理员编辑单人时可用） -->
    <NCard
      v-if="canEditTags"
      size="small"
      :title="t('userTags.title')"
      class="permission-group-card user-tags-editor-card"
    >
      <div class="user-tags-editor">
        <div class="user-tags-input-row">
          <NInput
            v-model:value="tagInput"
            size="small"
            :maxlength="MAX_TAG_RUNES"
            :placeholder="t('userTags.placeholder')"
            :disabled="isSubmitting || editedTags.length >= MAX_TAGS"
            @keydown.enter.prevent="addTag"
          />
          <NButton
            size="small"
            :disabled="isSubmitting || !tagInput.trim() || editedTags.length >= MAX_TAGS"
            @click="addTag"
          >
            {{ t('userTags.add') }}
          </NButton>
        </div>
        <p v-if="tagError" class="tag-error">{{ tagError }}</p>
        <div class="user-tags-list">
          <span
            v-for="tag in editedTags"
            :key="tag"
            class="edited-tag-chip"
          >
            <span>{{ tag }}</span>
            <button
              type="button"
              class="edited-tag-remove"
              :aria-label="`${t('common.delete')} ${tag}`"
              :disabled="isSubmitting"
              @click="removeTag(tag)"
            >
              ×
            </button>
          </span>
          <span v-if="!editedTags.length" class="muted tag-empty">
            {{ t('userTags.empty') }}
          </span>
        </div>
        <div v-if="targets[0]" class="user-tags-preview">
          <span class="muted">{{ t('userTags.preview') }}</span>
          <UserIdentity
            :user-id="targets[0].userId"
            :display-name="targets[0].displayName"
            :role="targets[0].siteRole"
            :tags="editedTags"
            :link="false"
            compact
          />
        </div>
      </div>
    </NCard>

    <template v-if="canManageTargets">
      <!-- 快捷 Preset + 图例 -->
      <div class="permission-presets">
        <NButton size="tiny" @click="applyPresetShutdown">
          {{ t('permissions.preset.shutdownDiscussion') }}
        </NButton>
        <NButton size="tiny" @click="applyPresetReset">
          {{ t('permissions.preset.resetDefault') }}
        </NButton>
        <span class="muted">{{ t('workspaceUpdates.permissionHint') }}</span>
      </div>

      <div class="tri-legend">
        <span class="tri-legend-item">
          <span class="legend-dot legend-default" />{{ t('workspaceUpdates.legendDefault') }}
        </span>
        <span class="tri-legend-item">
          <span class="legend-dot legend-deny" />{{ t('permissions.deny') }}
        </span>
        <span class="tri-legend-item">
          <span class="legend-dot legend-allow" />{{ t('permissions.allow') }}
        </span>
        <span class="tri-legend-item">
          <span class="legend-dot legend-mixed" />{{ t('workspaceUpdates.legendMixed') }}
        </span>
      </div>

      <!-- 搜索 -->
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
            :class="{
              'is-changed': (sliderState[code] ?? 'default') !== initialState(code),
            }"
          >
            <span class="permission-item-name">
              {{ t(permissionCodeLabelKey(code)) }}
            </span>
            <PermissionTriToggle
              :model-value="sliderState[code] ?? 'default'"
              :initial-value="initialState(code)"
              :default-effective="defaultEffectiveFor(code)"
              :disabled="isSubmitting"
              :label="t(permissionCodeLabelKey(code))"
              @update:model-value="(value) => setState(code, value)"
            />
          </div>
        </NCard>

        <NCard
          v-if="showAdminPermissions"
          size="small"
          :title="t('adminCapabilities.title')"
          class="permission-group-card admin-capabilities-card"
        >
          <div
            v-for="item in ADMIN_CAPABILITY_ITEMS"
            :key="item.code"
            class="permission-item-row"
            :class="{
              'is-changed':
                (adminSliderState[item.code] ?? 'default') !==
                initialAdminState(item.code),
            }"
          >
            <span class="permission-item-name">
              {{ t(item.label) }}
            </span>
            <PermissionTriToggle
              :model-value="adminSliderState[item.code] ?? 'default'"
              :initial-value="initialAdminState(item.code)"
              default-effective="deny"
              :disabled="isSubmitting"
              :label="t(item.label)"
              @update:model-value="(value) => setAdminState(item.code, value)"
            />
          </div>
        </NCard>
      </div>
    </template>

    <NAlert v-if="dialogError" type="error" class="permission-alert">
      {{ dialogError }}
    </NAlert>

    <template #footer>
      <div class="permission-dialog-footer">
        <ReasonAction
          :action-label="t('permissions.apply')"
          :auto-reason="t('permissions.apply')"
          button-class="primary"
          :disabled="!canSubmit"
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

.user-tags-editor-card {
  margin-bottom: 10px;
}

.user-tags-editor {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.user-tags-input-row {
  display: flex;
  gap: 8px;
  align-items: center;
}

.tag-error {
  margin: 0;
  font-size: 12px;
  color: var(--danger, #dc2626);
}

.user-tags-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
}

.edited-tag-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 12px;
  border: 1px solid color-mix(in srgb, currentColor 18%, transparent);
  background: color-mix(in srgb, currentColor 6%, transparent);
}

.edited-tag-remove {
  border: none;
  background: transparent;
  color: inherit;
  cursor: pointer;
  padding: 0 2px;
  font-size: 14px;
  line-height: 1;
  opacity: 0.7;
}

.edited-tag-remove:hover:not(:disabled) {
  opacity: 1;
}

.tag-empty {
  font-size: 12px;
}

.user-tags-preview {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 12.5px;
  padding-top: 4px;
  border-top: 1px dashed color-mix(in srgb, currentColor 10%, transparent);
}

.preview-name {
  font-weight: 600;
}

.permission-presets {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 8px;
  font-size: 13px;
}

.tri-legend {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  align-items: center;
  margin-bottom: 10px;
  font-size: 12px;
  color: var(--muted, #64748b);
}

.tri-legend-item {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.legend-dot {
  width: 10px;
  height: 10px;
  border-radius: 999px;
  display: inline-block;
}

.legend-default {
  background: #cbd5e1;
}

.legend-deny {
  background: #ef4444;
}

.legend-allow {
  background: #22c55e;
}

.legend-mixed {
  background: #3b82f6;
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
  justify-content: space-between;
  gap: 10px;
  padding: 5px 6px;
  border-left: 3px solid transparent;
  border-bottom: 1px dashed color-mix(in srgb, currentColor 8%, transparent);
  border-radius: 6px;
  transition:
    background-color 0.14s ease,
    border-color 0.14s ease;
}

.permission-item-row.is-changed {
  border-left-color: #3b82f6;
  background: color-mix(in srgb, #3b82f6 7%, transparent);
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
  padding: 6px 14px 10px;
}

.permission-dialog-footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

.permission-search {
  margin-bottom: 12px;
}
</style>
