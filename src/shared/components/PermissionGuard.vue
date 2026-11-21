<script setup lang="ts">
import { computed } from 'vue'
import { useWorkspace } from '../domain/useWorkspace'
import { permissionCodeLabelKey } from '../domain/role-catalog'
import type { PermissionCode, PermissionVerdict } from '../domain/types'

/**
 * 细粒度权限包装组件：同时校验域内角色等级与个人 allow/deny 覆盖。
 *
 * - 默认插槽：权限通过时渲染。
 * - `fallback` 插槽：权限不足时的自定义降级 UI。
 * - `suspended` 插槽 / 默认提示：权限被管理员「独立关闭」（override deny）
 *   时展示，文案自动带上被暂停的权限名。
 *
 * 与 v-permission 指令共享同一套判定逻辑（shared/domain/permission.ts）。
 */
const props = withDefaults(
  defineProps<{
    permission: PermissionCode | PermissionCode[]
    /** 多个权限时的组合方式：全部满足或任一满足。 */
    mode?: 'all' | 'any'
  }>(),
  { mode: 'all' },
)

const { can, verdict } = useWorkspace()

const codes = computed<PermissionCode[]>(() =>
  Array.isArray(props.permission) ? props.permission : [props.permission],
)

const allowed = computed(() => {
  const results = codes.value.map((code) => can(code))
  return props.mode === 'any' ? results.some(Boolean) : results.every(Boolean)
})

/** 被覆盖拒绝的权限位：用于「已被管理员暂停」提示。 */
const suspendedVerdict = computed<PermissionVerdict | null>(() => {
  for (const code of codes.value) {
    const result = verdict(code)
    if (!result.granted && result.source === 'override') return result
  }
  return null
})
</script>

<template>
  <slot v-if="allowed" />
  <slot
    v-else-if="suspendedVerdict"
    name="suspended"
    :verdict="suspendedVerdict"
  >
    <div class="card status-card permission-suspended">
      <p class="error-message">
        {{ $t('permissions.suspendedByAdmin', { label: $t(permissionCodeLabelKey(suspendedVerdict.code)) }) }}
      </p>
    </div>
  </slot>
  <slot
    v-else
    name="fallback"
  >
    <span class="muted">{{ $t('team.forbidden') }}</span>
  </slot>
</template>
