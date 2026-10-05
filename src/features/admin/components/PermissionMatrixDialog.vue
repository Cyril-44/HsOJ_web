<script setup lang="ts">
import { notify, useNotificationMessage } from '../../../shared/notifications/notifications'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  NAlert,
  NButton,
  NCard,
  NInput,
  NModal,
  NTag,
} from 'naive-ui'
import { adminApi } from '../api'
import type { BatchPermissionsResult } from '../types'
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
  DomainRole,
  PermissionCode,
} from '../../../shared/domain/types'
import { useDomainStore } from '../../../shared/domain/stores/domain'
import { getApiErrorMessage } from '../../../shared/api/http'

/**
 * 权限分组矩阵弹窗（后台批量面板与团队用户管理共用）：
 * 按【题目/比赛/讨论/博客/其他】分组呈现「允许 / 禁止」双 CheckboxGroup，
 * 未勾选 = 继承，映射后端 BatchPermissionsRequest 的 allow/deny/clear；
 * 提交需审计原因 + reCAPTCHA v3 静默验证。
 */
export type PermissionTargetRow = {
  userId: string
  displayName: string
  role: DomainRole
  allowPermissions?: PermissionCode[]
  denyPermissions?: PermissionCode[]
}

const props = withDefaults(
  defineProps<{
    show: boolean
    targets: PermissionTargetRow[]
    domainId: string
    currentRole: DomainRole
    preset?: 'shutdown-discussion'
  }>(),
  { preset: undefined },
)

const emit = defineEmits<{
  'update:show': [value: boolean]
  applied: [result: BatchPermissionsResult]
}>()

const { t } = useI18n()
const domainStore = useDomainStore()

const allowSet = ref<Set<PermissionCode>>(new Set())
const denySet = ref<Set<PermissionCode>>(new Set())
const reason = ref('')
const isSubmitting = ref(false)
const dialogError = useNotificationMessage('error')

// 打开时初始化草稿：单目标回填其当前覆盖；批量默认空（可带 Preset）。
watch(
  () => props.show,
  (open) => {
    if (!open) return
    allowSet.value = new Set()
    denySet.value = new Set()
    if (props.targets.length === 1) {
      allowSet.value = new Set(props.targets[0].allowPermissions ?? [])
      denySet.value = new Set(props.targets[0].denyPermissions ?? [])
    }
    if (props.preset === 'shutdown-discussion') applyPresetShutdown()
    reason.value = ''
    dialogError.value = ''
  },
)

function applyPresetShutdown() {
  for (const code of ['discussion.create', 'discussion.reply'] as PermissionCode[]) {
    allowSet.value.delete(code)
    denySet.value.add(code)
  }
}

function applyPresetReset() {
  allowSet.value = new Set()
  denySet.value = new Set()
}

/** 行级三态：勾 ✓ = 允许，勾 ✗ = 禁止，都不勾 = 默认（继承）。 */
function stateOf(code: PermissionCode): 'allow' | 'deny' | 'default' {
  if (allowSet.value.has(code)) return 'allow'
  if (denySet.value.has(code)) return 'deny'
  return 'default'
}

function togglePermission(kind: 'allow' | 'deny', code: PermissionCode) {
  const set = kind === 'allow' ? allowSet.value : denySet.value
  const other = kind === 'allow' ? denySet.value : allowSet.value
  if (set.has(code)) set.delete(code)
  else {
    set.add(code)
    other.delete(code) // 同一权限不能同时允许与禁止（后端 400 事务校验）
  }
}

const conflictCodes = computed<PermissionCode[]>(() =>
  Array.from(allowSet.value).filter((code) => denySet.value.has(code)),
)

function currentDraft(): PermissionDraft {
  const draft: PermissionDraft = {}
  for (const code of allowSet.value) draft[code] = 'allow'
  for (const code of denySet.value) draft[code] = 'deny'
  return draft
}

const hasAnyChange = computed(() => {
  const draft = currentDraft()
  return props.targets.some((row) => {
    const update = buildPermissionUpdate(row.userId, draft, {
      allow: row.allowPermissions,
      deny: row.denyPermissions,
    })
    return (
      update.allow.length > 0 || update.deny.length > 0 || update.clear.length > 0
    )
  })
})

const canSubmit = computed(
  () =>
    !isSubmitting.value &&
    reason.value.trim().length > 0 &&
    conflictCodes.value.length === 0 &&
    hasAnyChange.value,
)

async function submitChanges() {
  if (!canSubmit.value) return
  isSubmitting.value = true
  dialogError.value = ''
  try {
    const draft = currentDraft()
    const updates = props.targets.map((row) =>
      buildPermissionUpdate(row.userId, draft, {
        allow: row.allowPermissions,
        deny: row.denyPermissions,
      }),
    )
    const result = await adminApi.batchUpdatePermissions(
      props.domainId,
      { updates, reason: reason.value.trim(), scope: 'domain' },
    )
    notify(t('permissions.dialog.applied', { count: result.items.length }), 'success')
    for (const item of result.items) {
      domainStore.patchMembershipOverrides(
        props.domainId,
        item.userId,
        item.allowPermissions,
        item.denyPermissions,
      )
    }
    emit('applied', result)
  } catch (error: unknown) {
    dialogError.value = getApiErrorMessage(error)
  } finally {
    isSubmitting.value = false
  }
}

function roleTagType(role: DomainRole): 'warning' | 'error' | 'info' | 'default' {
  if (role === 'owner') return 'warning'
  if (role === 'super_admin') return 'error'
  if (role === 'admin') return 'info'
  return 'default'
}

/** 对外暴露：当前操作者是否可管理目标行（严格高于目标且非自己）。 */
const canManageTargets = computed(() =>
  props.targets.every(
    (row) => outranks(props.currentRole, row.role) && row.role !== 'owner',
  ),
)
</script>

<template>
  <NModal
    :show="show"
    preset="card"
    class="permission-dialog"
    :title="t('permissions.dialog.title', { count: targets.length })"
    :style="{ width: 'min(620px, calc(100vw - 32px))' }"
    :content-style="{ maxHeight: '55vh', overflowY: 'auto', paddingRight: '12px' }"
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
        {{ row.displayName }} · {{ t(roleLabelKey(row.role)) }}
      </NTag>
    </div>

    <!-- 快捷 Preset -->
    <div class="permission-presets">
      <NButton
        size="tiny"
        @click="applyPresetShutdown"
      >
        {{ t('permissions.preset.shutdownDiscussion') }}
      </NButton>
      <NButton
        size="tiny"
        @click="applyPresetReset"
      >
        {{ t('permissions.preset.resetDefault') }}
      </NButton>
      <span class="muted">{{ t('permissions.dialog.triStateHint') }}</span>
    </div>

    <!-- 权限分组：卡片竖直排列；每个权限一行 ✓/✗ 双复选框三态。
         ✓ 勾选=允许（绿），✗ 勾选=禁止（红），未选=默认（浅色图标）。 -->
    <div class="permission-groups">
      <NCard
        v-for="group in PERMISSION_GROUPS"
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
          <label
            class="tri-check tri-check--allow"
            :class="{ 'tri-check--on': stateOf(code) === 'allow' }"
            :title="t('permissions.allow')"
          >
            <input
              type="checkbox"
              :checked="stateOf(code) === 'allow'"
              @change="togglePermission('allow', code)"
            >
            <span class="tri-glyph">✓</span>
          </label>
          <label
            class="tri-check tri-check--deny"
            :class="{ 'tri-check--on': stateOf(code) === 'deny' }"
            :title="t('permissions.deny')"
          >
            <input
              type="checkbox"
              :checked="stateOf(code) === 'deny'"
              @change="togglePermission('deny', code)"
            >
            <span class="tri-glyph">✗</span>
          </label>
        </div>
      </NCard>
    </div>

    <NAlert
      v-if="conflictCodes.length > 0"
      type="error"
      class="permission-alert"
    >
      {{ t('permissions.dialog.conflict') }}
    </NAlert>

    <label class="permission-reason">
      {{ t('permissions.dialog.reason') }}
      <NInput
        v-model:value="reason"
        type="textarea"
        :rows="2"
        :maxlength="2048"
        :placeholder="t('permissions.dialog.reasonPlaceholder')"
      />
    </label>

    <template #footer>
      <div class="permission-dialog-footer">
        <NButton @click="emit('update:show', false)">
          {{ t('common.cancel') }}
        </NButton>
        <NButton
          type="primary"
          :loading="isSubmitting"
          :disabled="!canSubmit || !canManageTargets"
          @click="submitChanges"
        >
          {{ t('permissions.apply') }}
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

/* 三态复选框：默认浅色无色（=继承默认），选中后绿勾 / 红叉凸显。 */
.tri-check {
  position: relative;
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 26px;
  border: 1px solid color-mix(in srgb, currentColor 18%, transparent);
  border-radius: 6px;
  cursor: pointer;
  user-select: none;
}

.tri-check input {
  position: absolute;
  width: 1px;
  height: 1px;
  opacity: 0;
}

.tri-glyph {
  font-size: 14px;
  font-weight: 700;
  line-height: 1;
  color: color-mix(in srgb, currentColor 22%, transparent);
}

.tri-check--allow.tri-check--on {
  border-color: #2f9e6e;
  background: color-mix(in srgb, #2f9e6e 12%, transparent);
}

.tri-check--allow.tri-check--on .tri-glyph {
  color: #2f9e6e;
}

.tri-check--deny.tri-check--on {
  border-color: #e5484d;
  background: color-mix(in srgb, #e5484d 12%, transparent);
}

.tri-check--deny.tri-check--on .tri-glyph {
  color: #e5484d;
}

.tri-check:hover {
  border-color: color-mix(in srgb, currentColor 35%, transparent);
}

.permission-alert {
  margin-bottom: 10px;
}

.permission-reason {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 13px;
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
</style>
