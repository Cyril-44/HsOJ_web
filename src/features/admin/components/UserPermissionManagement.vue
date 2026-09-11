<script setup lang="ts">
import { computed, h, ref } from 'vue'
import {
  NAlert,
  NButton,
  NCard,
  NCheckbox,
  NCheckboxGroup,
  NDataTable,
  NDatePicker,
  NInput,
  NModal,
  NSelect,
  NTag,
  NTooltip,
  type DataTableColumns,
} from 'naive-ui'
import type { AdminUserRow, BatchPermissionsResult } from '../types'
import { adminApi } from '../api'
import {
  buildPermissionUpdate,
  isDiscussionShutDown,
  type PermissionDraft,
} from '../../../shared/domain/permission'
import {
  DOMAIN_ROLES,
  MIN_ROLE_FOR_PERMISSION_MANAGEMENT,
  PERMISSION_GROUPS,
  outranks,
  permissionCodeLabelKey,
  roleLabelKey,
} from '../../../shared/domain/role-catalog'
import type {
  DomainRole,
  PermissionCode,
} from '../../../shared/domain/types'
import RecaptchaV2 from '../../../shared/components/RecaptchaV2.vue'
import { isRecaptchaV2Configured } from '../../../shared/domain/useRecaptcha'
import { useDomainStore } from '../../../shared/domain/stores/domain'
import { getApiErrorMessage } from '../../../shared/api/http'
import { useLocale } from '../../../shared/i18n/useLocale'
import { useI18n } from 'vue-i18n'

/**
 * 后台「用户权限集中管理面板」。
 *
 * - 多维度筛选：用户组（角色）、注册时间区间、权限状态（有覆盖/纯净/已关停讨论）。
 * - 批量操作：勾选用户 → 弹窗内按【题目/比赛/讨论/博客/其他】分组呈现
 *   「允许 / 禁止」双 CheckboxGroup 矩阵（未勾选 = 继承，映射后端
 *   BatchPermissionsRequest 的 allow/deny/clear 三态），一键关停讨论、
 *   重置为默认权限为快捷 Preset。
 * - 角色等级限制：Admin 无法管理 SuperAdmin/Owner（严格高于目标才可操作），
 *   也不允许调整自己的权限——不可管理的行勾选框禁用，操作按钮禁用并以
 *   Tooltip 说明原因。
 * - 敏感操作接入 reCAPTCHA v2 Checkbox（openapi: v2_checkbox）。
 */
const props = withDefaults(
  defineProps<{
    domainId: string
    users: AdminUserRow[]
    /** 当前操作者在域内的角色。 */
    currentRole: DomainRole
    currentUserId?: string
  }>(),
  { currentUserId: '' },
)

const emit = defineEmits<{
  applied: [result: BatchPermissionsResult]
}>()

const { t } = useI18n()
const { locale } = useLocale()
const domainStore = useDomainStore()

/* ------------------------------- 多维度筛选 ------------------------------ */

type StatusFilter = 'all' | 'has_override' | 'clean' | 'discussion_shutdown'
const roleFilter = ref<DomainRole | 'all'>('all')
const joinedRange = ref<[number, number] | null>(null)
const statusFilter = ref<StatusFilter>('all')

const roleOptions = [
  { label: t('permissions.filter.allRoles'), value: 'all' },
  ...DOMAIN_ROLES.map((role) => ({ label: t(roleLabelKey(role)), value: role })),
]

const statusOptions = [
  { label: t('permissions.filter.allStatuses'), value: 'all' },
  { label: t('permissions.filter.hasOverride'), value: 'has_override' },
  { label: t('permissions.filter.clean'), value: 'clean' },
  { label: t('permissions.filter.discussionShutdown'), value: 'discussion_shutdown' },
]

const filteredRows = computed<AdminUserRow[]>(() => {
  return props.users.filter((row) => {
    if (roleFilter.value !== 'all' && row.role !== roleFilter.value) return false
    if (joinedRange.value) {
      if (!row.joinedAt) return false
      const joined = new Date(row.joinedAt).getTime()
      const [start, end] = joinedRange.value
      if (joined < start || joined > end + 86_399_000) return false
    }
    const overrideCount =
      row.allowPermissions.length + row.denyPermissions.length
    switch (statusFilter.value) {
      case 'has_override':
        if (overrideCount === 0) return false
        break
      case 'clean':
        if (overrideCount > 0) return false
        break
      case 'discussion_shutdown':
        if (!isDiscussionShutDown({ allow: row.allowPermissions, deny: row.denyPermissions }))
          return false
        break
    }
    return true
  })
})

/* --------------------------- 角色等级操作限制 ---------------------------- */

/** Admin 不能管理 SuperAdmin/Owner；任何人不能调整自己的权限。 */
function manageable(row: AdminUserRow): boolean {
  return row.userId !== props.currentUserId && outranks(props.currentRole, row.role)
}

function disabledReason(row: AdminUserRow): string {
  if (row.userId === props.currentUserId) return t('permissions.cannotManageSelf')
  if (!outranks(props.currentRole, row.role)) return t('permissions.rankInsufficient')
  return ''
}

const canManageAnyone = computed(() =>
  outranks(props.currentRole, MIN_ROLE_FOR_PERMISSION_MANAGEMENT),
)

/* -------------------------------- 表格 ---------------------------------- */

const checkedKeys = ref<string[]>([])

const checkedRows = computed<AdminUserRow[]>(() =>
  filteredRows.value.filter((row) => checkedKeys.value.includes(row.userId)),
)

function roleTagType(role: DomainRole): 'warning' | 'error' | 'info' | 'default' {
  if (role === 'owner') return 'warning'
  if (role === 'super_admin') return 'error'
  if (role === 'admin') return 'info'
  return 'default'
}

function formatJoined(iso?: string): string {
  if (!iso) return '—'
  return new Date(iso).toLocaleDateString(locale.value === 'zh-CN' ? 'zh-CN' : 'en-US')
}

const columns = computed<DataTableColumns<AdminUserRow>>(() => [
  {
    type: 'selection',
    disabled: (row) => !manageable(row),
  },
  {
    title: t('permissions.column.user'),
    key: 'displayName',
    render: (row) =>
      h('span', { class: 'permission-user-cell' }, [
        h('span', row.displayName),
        h('span', { class: 'mono permission-user-id' }, row.userId.slice(0, 8)),
      ]),
  },
  {
    title: t('permissions.column.role'),
    key: 'role',
    width: 120,
    render: (row) =>
      h(NTag, { type: roleTagType(row.role), size: 'small', bordered: false }, {
        default: () => t(roleLabelKey(row.role)),
      }),
  },
  {
    title: t('permissions.column.joinedAt'),
    key: 'joinedAt',
    width: 130,
    render: (row) => formatJoined(row.joinedAt),
  },
  {
    title: t('permissions.column.status'),
    key: 'status',
    render: (row) => {
      const nodes = []
      if (row.denyPermissions.length > 0) {
        nodes.push(
          h(NTag, { type: 'error', size: 'small', bordered: false, class: 'permission-tag' }, {
            default: () => `−${row.denyPermissions.length}`,
          }),
        )
      }
      if (row.allowPermissions.length > 0) {
        nodes.push(
          h(NTag, { type: 'success', size: 'small', bordered: false, class: 'permission-tag' }, {
            default: () => `+${row.allowPermissions.length}`,
          }),
        )
      }
      if (nodes.length === 0) {
        nodes.push(h('span', { class: 'muted' }, t('permissions.inherit')))
      }
      return h('span', { class: 'permission-status-cell' }, nodes)
    },
  },
  {
    title: t('common.actions'),
    key: 'actions',
    width: 120,
    render: (row) => {
      const button = h(
        NButton,
        {
          size: 'small',
          disabled: !manageable(row),
          onClick: () => openDialog([row]),
        },
        { default: () => t('permissions.adjust') },
      )
      if (manageable(row)) return button
      return h(NTooltip, {}, { trigger: () => button, default: () => disabledReason(row) })
    },
  },
])

/* ----------------------------- 权限分组弹窗 ------------------------------ */

const isDialogOpen = ref(false)
const targets = ref<AdminUserRow[]>([])
const allowSet = ref<Set<PermissionCode>>(new Set())
const denySet = ref<Set<PermissionCode>>(new Set())
const reason = ref('')
const captchaToken = ref('')
const captchaRef = ref<InstanceType<typeof RecaptchaV2> | null>(null)
const isSubmitting = ref(false)
const dialogError = ref('')
const successCount = ref<number | null>(null)

function openDialog(rows: AdminUserRow[], preset?: 'shutdown-discussion') {
  targets.value = rows
  allowSet.value = new Set()
  denySet.value = new Set()
  if (rows.length === 1) {
    // 单用户编辑：回填该用户当前覆盖，便于增量修改。
    allowSet.value = new Set(rows[0].allowPermissions)
    denySet.value = new Set(rows[0].denyPermissions)
  }
  if (preset === 'shutdown-discussion') {
    for (const code of ['discussion.create', 'discussion.reply'] as PermissionCode[]) {
      allowSet.value.delete(code)
      denySet.value.add(code)
    }
  }
  reason.value = ''
  captchaToken.value = ''
  dialogError.value = ''
  successCount.value = null
  isDialogOpen.value = true
  captchaRef.value?.reset()
}

function openBatchDialog() {
  openDialog(checkedRows.value)
}

function applyPresetShutdown() {
  for (const code of ['discussion.create', 'discussion.reply'] as PermissionCode[]) {
    allowSet.value.delete(code)
    denySet.value.add(code)
  }
}

function applyPresetReset() {
  // 重置为默认权限 = 清空所有覆盖（继承角色基线）。
  allowSet.value = new Set()
  denySet.value = new Set()
}

function groupChecked(groupCodes: readonly PermissionCode[], kind: 'allow' | 'deny'): PermissionCode[] {
  const set = kind === 'allow' ? allowSet.value : denySet.value
  return groupCodes.filter((code) => set.has(code))
}

function onGroupChange(
  kind: 'allow' | 'deny',
  groupCodes: readonly PermissionCode[],
  values: Array<string | number | boolean>,
) {
  const set = kind === 'allow' ? allowSet.value : denySet.value
  for (const code of groupCodes) set.delete(code)
  for (const value of values) set.add(value as PermissionCode)
  // 同一权限不允许同时出现在允许与禁止集合（后端 400 事务校验）。
  const other = kind === 'allow' ? denySet.value : allowSet.value
  for (const value of values) other.delete(value as PermissionCode)
}

const conflictCodes = computed<PermissionCode[]>(() =>
  Array.from(allowSet.value).filter((code) => denySet.value.has(code)),
)

const hasAnyChange = computed(() => {
  const draft = currentDraft()
  return targets.value.some((row) => {
    const update = buildPermissionUpdate(row.userId, draft, {
      allow: row.allowPermissions,
      deny: row.denyPermissions,
    })
    return (
      update.allow.length > 0 || update.deny.length > 0 || update.clear.length > 0
    )
  })
})

function currentDraft(): PermissionDraft {
  const draft: PermissionDraft = {}
  for (const code of allowSet.value) draft[code] = 'allow'
  for (const code of denySet.value) draft[code] = 'deny'
  return draft
}

const canSubmit = computed(
  () =>
    !isSubmitting.value &&
    reason.value.trim().length > 0 &&
    conflictCodes.value.length === 0 &&
    hasAnyChange.value &&
    (!isRecaptchaV2Configured() || captchaToken.value.length > 0),
)

async function submitChanges() {
  if (!canSubmit.value) return
  isSubmitting.value = true
  dialogError.value = ''
  try {
    const draft = currentDraft()
    const updates = targets.value.map((row) =>
      buildPermissionUpdate(row.userId, draft, {
        allow: row.allowPermissions,
        deny: row.denyPermissions,
      }),
    )
    const result = await adminApi.batchUpdatePermissions(
      props.domainId,
      { updates, reason: reason.value.trim(), scope: 'domain' },
      captchaToken.value,
    )
    successCount.value = result.items.length
    for (const item of result.items) {
      domainStore.patchMembershipOverrides(
        props.domainId,
        item.userId,
        item.allowPermissions,
        item.denyPermissions,
      )
    }
    emit('applied', result)
    checkedKeys.value = []
  } catch (error: unknown) {
    dialogError.value = getApiErrorMessage(error)
  } finally {
    isSubmitting.value = false
  }
}
</script>

<template>
  <section class="user-permission-management">
    <!-- 当前操作者权限不足提示 -->
    <NAlert
      v-if="!canManageAnyone"
      type="warning"
      :show-icon="true"
      class="permission-alert"
    >
      {{ $t('permissions.panelLocked', { role: $t(roleLabelKey(currentRole)) }) }}
    </NAlert>

    <!-- 多维度筛选 -->
    <div class="card permission-filter-bar">
      <label>
        {{ $t('permissions.column.role') }}
        <NSelect
          v-model:value="roleFilter"
          :options="roleOptions"
          size="small"
          class="permission-select"
        />
      </label>
      <label>
        {{ $t('permissions.filter.joinedAt') }}
        <NDatePicker
          v-model:value="joinedRange"
          type="daterange"
          size="small"
          clearable
        />
      </label>
      <label>
        {{ $t('permissions.filter.status') }}
        <NSelect
          v-model:value="statusFilter"
          :options="statusOptions"
          size="small"
          class="permission-select"
        />
      </label>
    </div>

    <!-- 批量操作工具条 -->
    <div class="permission-batch-bar">
      <span class="muted">
        {{ $t('permissions.selectedCount', { count: checkedRows.length }) }}
      </span>
      <div class="permission-batch-actions">
        <NButton
          size="small"
          type="primary"
          :disabled="checkedRows.length === 0"
          @click="openBatchDialog"
        >
          {{ $t('permissions.batchAdjust') }}
        </NButton>
        <NButton
          size="small"
          :disabled="checkedRows.length === 0"
          @click="openDialog(checkedRows, 'shutdown-discussion')"
        >
          {{ $t('permissions.preset.shutdownDiscussion') }}
        </NButton>
        <NButton
          size="small"
          :disabled="checkedRows.length === 0"
          @click="openDialog(checkedRows)"
        >
          {{ $t('permissions.preset.resetDefault') }}
        </NButton>
      </div>
    </div>

    <!-- 用户多选表格 -->
    <div class="card">
      <NDataTable
        v-model:checked-row-keys="checkedKeys"
        :columns="columns"
        :data="filteredRows"
        :row-key="(row: AdminUserRow) => row.userId"
        :bordered="false"
        size="small"
        :max-height="480"
      />
    </div>

    <!-- 权限分组矩阵弹窗 -->
    <NModal
      v-model:show="isDialogOpen"
      preset="card"
      class="permission-dialog"
      :title="$t('permissions.dialog.title', { count: targets.length })"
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
          {{ row.displayName }} · {{ $t(roleLabelKey(row.role)) }}
        </NTag>
      </div>

      <!-- 快捷 Preset -->
      <div class="permission-presets">
        <NButton
          size="tiny"
          @click="applyPresetShutdown"
        >
          {{ $t('permissions.preset.shutdownDiscussion') }}
        </NButton>
        <NButton
          size="tiny"
          @click="applyPresetReset"
        >
          {{ $t('permissions.preset.resetDefault') }}
        </NButton>
        <span class="muted">{{ $t('permissions.dialog.triStateHint') }}</span>
      </div>

      <!-- 权限分组矩阵：允许 / 禁止 双 CheckboxGroup -->
      <div class="permission-groups">
        <NCard
          v-for="group in PERMISSION_GROUPS"
          :key="group.key"
          size="small"
          :title="$t(group.labelKey)"
          class="permission-group-card"
        >
          <div class="permission-group-row">
            <span class="permission-group-label permission-group-label--allow">
              {{ $t('permissions.allow') }}
            </span>
            <NCheckboxGroup
              :value="groupChecked(group.codes, 'allow')"
              @update:value="(values) => onGroupChange('allow', group.codes, values)"
            >
              <NCheckbox
                v-for="code in group.codes"
                :key="code"
                :value="code"
                :label="$t(permissionCodeLabelKey(code))"
              />
            </NCheckboxGroup>
          </div>
          <div class="permission-group-row">
            <span class="permission-group-label permission-group-label--deny">
              {{ $t('permissions.deny') }}
            </span>
            <NCheckboxGroup
              :value="groupChecked(group.codes, 'deny')"
              @update:value="(values) => onGroupChange('deny', group.codes, values)"
            >
              <NCheckbox
                v-for="code in group.codes"
                :key="code"
                :value="code"
                :label="$t(permissionCodeLabelKey(code))"
              />
            </NCheckboxGroup>
          </div>
        </NCard>
      </div>

      <NAlert
        v-if="conflictCodes.length > 0"
        type="error"
        class="permission-alert"
      >
        {{ $t('permissions.dialog.conflict') }}
      </NAlert>
      <NAlert
        v-if="successCount !== null"
        type="success"
        class="permission-alert"
      >
        {{ $t('permissions.dialog.applied', { count: successCount }) }}
      </NAlert>
      <p
        v-if="dialogError"
        class="error-message"
      >
        {{ dialogError }}
      </p>

      <!-- 操作原因（审计） + reCAPTCHA v2 -->
      <label class="permission-reason">
        {{ $t('permissions.dialog.reason') }}
        <NInput
          v-model:value="reason"
          type="textarea"
          :rows="2"
          :maxlength="2048"
          :placeholder="$t('permissions.dialog.reasonPlaceholder')"
        />
      </label>
      <RecaptchaV2
        ref="captchaRef"
        @verified="(token) => (captchaToken = token)"
        @expired="() => (captchaToken = '')"
      />

      <template #footer>
        <div class="permission-dialog-footer">
          <NButton @click="isDialogOpen = false">
            {{ $t('common.cancel') }}
          </NButton>
          <NButton
            type="primary"
            :loading="isSubmitting"
            :disabled="!canSubmit"
            @click="submitChanges"
          >
            {{ $t('permissions.apply') }}
          </NButton>
        </div>
      </template>
    </NModal>
  </section>
</template>

<style scoped>
.permission-filter-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
  align-items: end;
  margin-bottom: 12px;
}

.permission-filter-bar label {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 13px;
}

.permission-select {
  min-width: 160px;
}

.permission-batch-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
  font-size: 13px;
}

.permission-batch-actions {
  display: flex;
  gap: 8px;
}

.permission-user-cell {
  display: inline-flex;
  align-items: baseline;
  gap: 8px;
}

.permission-user-id {
  font-size: 12px;
  opacity: 0.55;
}

.permission-status-cell {
  display: inline-flex;
  gap: 4px;
}

.permission-tag {
  margin-right: 4px;
}

.permission-alert {
  margin-bottom: 12px;
}

.permission-dialog {
  max-width: 720px;
}

.permission-targets {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 12px;
}

.permission-presets {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
  font-size: 13px;
}

.permission-groups {
  display: grid;
  gap: 12px;
  grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
  margin-bottom: 12px;
}

.permission-group-row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
}

.permission-group-label {
  flex: none;
  width: 36px;
  font-size: 13px;
  font-weight: 600;
  line-height: 22px;
}

.permission-group-label--allow {
  color: #2f9e6e;
}

.permission-group-label--deny {
  color: #e5484d;
}

.permission-reason {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 13px;
  margin-bottom: 12px;
}

.permission-dialog-footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
</style>
