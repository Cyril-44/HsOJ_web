<script setup lang="ts">
import { computed, h, ref, useSlots, watch } from 'vue'
import {
  NAlert,
  NButton,
  NDataTable,
  NDatePicker,
  NSelect,
  NTag,
  NTooltip,
  type DataTableColumns,
} from 'naive-ui'
import { useI18n } from 'vue-i18n'
import type { AdminUserRow, PermissionTarget } from '../types'
import { isDiscussionShutDown } from '../../../shared/domain/permission'
import {
  PERMISSION_ROLES,
  MIN_ROLE_FOR_PERMISSION_MANAGEMENT,
  outranks,
  roleLabelKey,
} from '../../../shared/domain/role-catalog'
import type { PermissionRole } from '../../../shared/domain/types'
import UserTags from '../../../shared/components/UserTags.vue'
import PermissionMatrixDialog from './PermissionMatrixDialog.vue'

/**
 * 后台「用户权限集中管理面板」。
 *
 * - 多维度筛选：用户组（角色）、注册时间区间、权限状态（有覆盖/纯净/已关停讨论）。
 * - 批量操作：勾选用户 → 弹出 PermissionMatrixDialog（保留/继承/允许/禁止，
 *   仅提交明确改动的权限），支持一键关停
 *   讨论、重置为默认权限 Preset。该弹窗与团队用户管理页共用。
 * - 角色等级限制：Admin 无法管理 SuperAdmin/Owner（严格高于目标才可操作），
 *   也不允许调整自己的权限——不可管理的行勾选框禁用，操作按钮禁用并以
 *   Tooltip 说明原因。
 */
const props = withDefaults(
  defineProps<{
    permissionTarget: PermissionTarget
    users: AdminUserRow[]
    /** 当前操作者在域内的角色。 */
    currentRole: PermissionRole
    currentUserId?: string
    loading?: boolean
    showRoleFilter?: boolean
    showLocalFilters?: boolean
    showJoinedAt?: boolean
    extraColumns?: DataTableColumns<AdminUserRow>
    minTableWidth?: number
  }>(),
  {
    currentUserId: '',
    loading: false,
    showRoleFilter: true,
    showLocalFilters: true,
    showJoinedAt: true,
    extraColumns: () => [],
    minTableWidth: 720,
  },
)

const emit = defineEmits<{
  applied: []
  search: []
}>()

const { t } = useI18n()
const slots = useSlots()

/* ------------------------------- 多维度筛选 ------------------------------ */

type StatusFilter = 'all' | 'has_override' | 'clean' | 'discussion_shutdown'
const roleFilter = ref<PermissionRole | 'all'>('all')
const joinedRange = ref<[number, number] | null>(null)
const statusFilter = ref<StatusFilter>('all')

const roleOptions = [
  { label: t('permissions.filter.allRoles'), value: 'all' },
  ...PERMISSION_ROLES.map((role) => ({
    label: t(roleLabelKey(role)),
    value: role,
  })),
]

const statusOptions = [
  { label: t('permissions.filter.allStatuses'), value: 'all' },
  { label: t('permissions.filter.hasOverride'), value: 'has_override' },
  { label: t('permissions.filter.clean'), value: 'clean' },
  {
    label: t('permissions.filter.discussionShutdown'),
    value: 'discussion_shutdown',
  },
]

const filteredRows = computed<AdminUserRow[]>(() => {
  return props.users.filter((row) => {
    if (roleFilter.value !== 'all' && row.role !== roleFilter.value)
      return false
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
        if (
          !isDiscussionShutDown({
            allow: row.allowPermissions,
            deny: row.denyPermissions,
          })
        )
          return false
        break
    }
    return true
  })
})

/* --------------------------- 角色等级操作限制 ---------------------------- */

/** Admin 不能管理 SuperAdmin/Owner；任何人不能调整自己的权限。 */
function manageable(row: AdminUserRow): boolean {
  return (
    row.isActive !== false && row.userId !== props.currentUserId && outranks(props.currentRole, row.role)
  )
}

function canEditRowTags(row: AdminUserRow): boolean {
  return (
    props.permissionTarget.kind === 'site' &&
    props.currentRole === 'super_admin' &&
    row.isActive !== false
  )
}

function canOpenRowDialog(row: AdminUserRow): boolean {
  return manageable(row) || canEditRowTags(row)
}

function disabledReason(row: AdminUserRow): string {
  if (row.userId === props.currentUserId)
    return t('permissions.cannotManageSelf')
  if (!outranks(props.currentRole, row.role)) {
    return t('permissions.rankInsufficient')
  }
  return ''
}

const canManageAnyone = computed(
  () =>
    props.currentRole === MIN_ROLE_FOR_PERMISSION_MANAGEMENT ||
    outranks(props.currentRole, MIN_ROLE_FOR_PERMISSION_MANAGEMENT),
)

/* -------------------------------- 表格 ---------------------------------- */

const checkedKeys = ref<string[]>([])
const dialogTargets = ref<AdminUserRow[]>([])
const isDialogOpen = ref(false)
const dialogPreset = ref<'shutdown-discussion' | 'reset-default' | undefined>(
  undefined,
)

const checkedRows = computed<AdminUserRow[]>(() =>
  filteredRows.value.filter(
    (row) => checkedKeys.value.includes(row.userId) && manageable(row),
  ),
)
watch(
  [filteredRows, () => props.currentRole, () => props.currentUserId],
  () => {
    const visible = new Set(
      filteredRows.value.filter(manageable).map((row) => row.userId),
    )
    checkedKeys.value = checkedKeys.value.filter((key) => visible.has(key))
  },
)

function roleTagType(
  role: PermissionRole,
): 'warning' | 'error' | 'info' | 'default' {
  if (role === 'owner') return 'warning'
  if (role === 'super_admin') return 'error'
  if (role === 'admin') return 'info'
  return 'default'
}

function formatJoined(iso?: string): string {
  if (!iso) return '—'
  return new Date(iso).toLocaleDateString()
}

function openDialog(
  rows: AdminUserRow[],
  preset?: 'shutdown-discussion' | 'reset-default',
) {
  dialogTargets.value = rows
  dialogPreset.value = preset
  isDialogOpen.value = true
}

const columns = computed<DataTableColumns<AdminUserRow>>(() => [
  {
    type: 'selection',
    disabled: (row) => !manageable(row),
  },
  {
    title: t('permissions.column.user'),
    key: 'displayName',
    minWidth: 200,
    render: (row) =>
      h('span', { class: 'permission-user-cell' }, [
        h('span', { class: 'permission-user-name-row' }, [
          h('span', row.displayName),
          row.tags?.length
            ? h(UserTags, {
                tags: row.tags,
                showRole: false,
                compact: true,
              })
            : null,
        ]),
        h(
          'span',
          { class: 'permission-user-id' },
          row.email || row.userId.slice(0, 8),
        ),
      ]),
  },
  {
    title: t('permissions.column.role'),
    key: 'role',
    width: slots.role ? 150 : 120,
    render: (row) =>
      slots.role?.({ user: row }) ??
      h(
        NTag,
        { type: roleTagType(row.role), size: 'small', bordered: false },
        { default: () => t(roleLabelKey(row.role)) },
      ),
  },
  ...props.extraColumns,
  ...(props.showJoinedAt
    ? [
        {
          title: t('permissions.column.joinedAt'),
          key: 'joinedAt',
          width: 130,
          render: (row: AdminUserRow) => formatJoined(row.joinedAt),
        },
      ]
    : []),
  {
    title: t('permissions.column.status'),
    key: 'status',
    render: (row) => {
      const nodes = []
      if (row.denyPermissions.length > 0) {
        nodes.push(
          h(
            NTag,
            {
              type: 'error',
              size: 'small',
              bordered: false,
              class: 'permission-tag',
            },
            { default: () => `−${row.denyPermissions.length}` },
          ),
        )
      }
      if (row.allowPermissions.length > 0) {
        nodes.push(
          h(
            NTag,
            {
              type: 'success',
              size: 'small',
              bordered: false,
              class: 'permission-tag',
            },
            { default: () => `+${row.allowPermissions.length}` },
          ),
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
    width: slots.actions ? 320 : 120,
    render: (row) => {
      const button = h(
        NButton,
        {
          size: 'small',
          disabled: !canOpenRowDialog(row),
          onClick: () => openDialog([row]),
        },
        { default: () => t('permissions.adjust') },
      )
      const permissionAction = canOpenRowDialog(row)
        ? button
        : h(
            NTooltip,
            {},
            { trigger: () => button, default: () => disabledReason(row) },
          )
      return h('div', { class: 'permission-row-actions' }, [
        permissionAction,
        slots.actions?.({ user: row }),
      ])
    },
  },
])

function onApplied() {
  isDialogOpen.value = false
  emit('applied')
  checkedKeys.value = []
}
</script>

<template>
  <section class="card user-permission-management">
    <!-- 当前操作者权限不足提示 -->
    <NAlert
      v-if="!canManageAnyone"
      type="warning"
      :show-icon="true"
      class="permission-alert"
    >
      {{
        $t('permissions.panelLocked', { role: $t(roleLabelKey(currentRole)) })
      }}
    </NAlert>

    <!-- Server filters render outside the local native form to avoid nested forms. -->
    <slot name="search-panel" />

    <!-- 多维度筛选 -->
    <form
      v-if="showRoleFilter || showLocalFilters || slots.filters"
      class="permission-filter-bar"
      @submit.prevent="emit('search')"
    >
      <slot name="filters" />
      <label v-if="showRoleFilter">
        {{ $t('permissions.column.role') }}
        <NSelect
          v-model:value="roleFilter"
          :options="roleOptions"
          size="small"
          class="permission-select"
        />
      </label>
      <label v-if="showLocalFilters">
        {{ $t('permissions.filter.joinedAt') }}
        <NDatePicker
          v-model:value="joinedRange"
          type="daterange"
          size="small"
          clearable
        />
      </label>
      <label v-if="showLocalFilters">
        {{ $t('permissions.filter.status') }}
        <NSelect
          v-model:value="statusFilter"
          :options="statusOptions"
          size="small"
          class="permission-select"
        />
      </label>
    </form>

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
          @click="openDialog(checkedRows)"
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
          @click="openDialog(checkedRows, 'reset-default')"
        >
          {{ $t('permissions.preset.resetDefault') }}
        </NButton>
      </div>
    </div>

    <!-- 用户多选表格 -->
    <NDataTable
      v-model:checked-row-keys="checkedKeys"
      :columns="columns"
      :data="filteredRows"
      :row-key="(row: AdminUserRow) => row.userId"
      :bordered="false"
      :loading="loading"
      :scroll-x="minTableWidth"
      size="small"
      :max-height="480"
    />
    <slot name="footer" />

    <!-- 权限分组矩阵弹窗（与团队用户管理共用） -->
    <PermissionMatrixDialog
      v-model:show="isDialogOpen"
      :targets="dialogTargets"
      :permission-target="permissionTarget"
      :current-role="currentRole"
      :current-user-id="currentUserId"
      :preset="dialogPreset"
      @applied="onApplied"
    />
  </section>
</template>

<style scoped>
.user-permission-management {
  min-width: 0;
}
.permission-filter-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
  align-items: end;
  margin-bottom: 12px;
}

.permission-filter-bar :deep(label) {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 13px;
  min-width: 0;
  max-width: 100%;
}
.permission-filter-bar :deep(select) {
  height: 32px;
  padding-block: 4px;
}

.permission-select {
  min-width: 160px;
}

.permission-batch-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
  font-size: 13px;
}

.permission-batch-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

:deep(.permission-user-cell) {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  overflow-wrap: anywhere;
}

:deep(.permission-user-name-row) {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

:deep(.permission-user-id) {
  font-size: 12px;
  opacity: 0.55;
}

:deep(.permission-status-cell) {
  display: inline-flex;
  gap: 4px;
}

:deep(.permission-tag) {
  margin-right: 4px;
}
:deep(.permission-row-actions) {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.permission-alert {
  margin-bottom: 12px;
}
</style>
