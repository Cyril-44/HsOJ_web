<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  NAlert,
  NButton,
  NCard,
  NCheckbox,
  NCheckboxGroup,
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
import RecaptchaV2 from '../../../shared/components/RecaptchaV2.vue'
import { isRecaptchaV2Configured } from '../../../shared/domain/useRecaptcha'
import { useDomainStore } from '../../../shared/domain/stores/domain'
import { getApiErrorMessage } from '../../../shared/api/http'

/**
 * 权限分组矩阵弹窗（后台批量面板与团队用户管理共用）：
 * 按【题目/比赛/讨论/博客/其他】分组呈现「允许 / 禁止」双 CheckboxGroup，
 * 未勾选 = 继承，映射后端 BatchPermissionsRequest 的 allow/deny/clear；
 * 提交需审计原因 + reCAPTCHA v2 Checkbox（openapi: v2_checkbox）。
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
const captchaToken = ref('')
const captchaRef = ref<InstanceType<typeof RecaptchaV2> | null>(null)
const isSubmitting = ref(false)
const dialogError = ref('')
const successCount = ref<number | null>(null)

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
    captchaToken.value = ''
    captchaRef.value?.reset()
    dialogError.value = ''
    successCount.value = null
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

function groupChecked(
  groupCodes: readonly PermissionCode[],
  kind: 'allow' | 'deny',
): PermissionCode[] {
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
  // 同一权限不能同时允许与禁止（后端 400 事务校验）。
  const other = kind === 'allow' ? denySet.value : allowSet.value
  for (const value of values) other.delete(value as PermissionCode)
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
    hasAnyChange.value &&
    (!isRecaptchaV2Configured() || captchaToken.value.length > 0),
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
  } catch (error: unknown) {
    dialogError.value = getApiErrorMessage(error)
  } finally {
    captchaRef.value?.reset()
    captchaToken.value = ''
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

    <!-- 权限分组矩阵：允许 / 禁止 双 CheckboxGroup -->
    <div class="permission-groups">
      <NCard
        v-for="group in PERMISSION_GROUPS"
        :key="group.key"
        size="small"
        :title="t(group.labelKey)"
        class="permission-group-card"
      >
        <div class="permission-group-row">
          <span class="permission-group-label permission-group-label--allow">
            {{ t('permissions.allow') }}
          </span>
          <NCheckboxGroup
            :value="groupChecked(group.codes, 'allow')"
            @update:value="(values) => onGroupChange('allow', group.codes, values)"
          >
            <NCheckbox
              v-for="code in group.codes"
              :key="code"
              :value="code"
              :label="t(permissionCodeLabelKey(code))"
            />
          </NCheckboxGroup>
        </div>
        <div class="permission-group-row">
          <span class="permission-group-label permission-group-label--deny">
            {{ t('permissions.deny') }}
          </span>
          <NCheckboxGroup
            :value="groupChecked(group.codes, 'deny')"
            @update:value="(values) => onGroupChange('deny', group.codes, values)"
          >
            <NCheckbox
              v-for="code in group.codes"
              :key="code"
              :value="code"
              :label="t(permissionCodeLabelKey(code))"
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
      {{ t('permissions.dialog.conflict') }}
    </NAlert>
    <NAlert
      v-if="successCount !== null"
      type="success"
      class="permission-alert"
    >
      {{ t('permissions.dialog.applied', { count: successCount }) }}
    </NAlert>
    <p
      v-if="dialogError"
      class="error-message"
    >
      {{ dialogError }}
    </p>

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
    <RecaptchaV2
      ref="captchaRef"
      @verified="(token) => (captchaToken = token)"
      @expired="() => (captchaToken = '')"
    />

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

.permission-alert {
  margin-bottom: 12px;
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
