import type { Directive, DirectiveBinding } from 'vue'
import router from '../../app/router'
import { useAuthStore } from '../../features/auth/stores/auth'
import { i18n } from '../i18n'
import { checkPermissions, type PermissionOverrides } from './permission'
import { useDomainStore } from './stores/domain'
import { GLOBAL_DOMAIN_ID, type PermissionCode } from './types'

const DISPLAY_NONE = 'v-permission-hidden'

function toCodes(value: unknown): PermissionCode[] {
  if (typeof value === 'string') return [value as PermissionCode]
  if (Array.isArray(value)) return value as PermissionCode[]
  return []
}

function evaluate(binding: DirectiveBinding<unknown>): boolean {
  const codes = toCodes(binding.value)
  if (codes.length === 0) return true
  const auth = useAuthStore()
  const domainStore = useDomainStore()

  // 指令运行在路由组件树内，直接读当前路由判断域作用域。
  const current = router.currentRoute.value
  const teamUuid = current.params.teamUuid
  const kind =
    typeof teamUuid === 'string' && teamUuid.length > 0
      ? 'team'
      : ((current.meta.domainKind as string | undefined) ?? 'global')

  let role: Parameters<typeof checkPermissions>[1] = 'guest'
  let overrides: PermissionOverrides = {}
  if (kind === 'personal') {
    // 个人域：作者即 owner，无个人覆盖。
    if (!auth.isAuthenticated) return false
    role = 'owner'
  } else {
    const domainId =
      kind === 'team' && typeof teamUuid === 'string' ? teamUuid : GLOBAL_DOMAIN_ID
    const membership = domainStore.membershipOf(domainId, auth.user?.id)
    role = membership?.role ?? 'guest'
    overrides = {
      allow: membership?.allowPermissions,
      deny: membership?.denyPermissions,
    }
  }

  return checkPermissions(codes, role, overrides, {
    isAuthenticated: auth.isAuthenticated,
    mode: binding.modifiers.any ? 'any' : 'all',
  })
}

/**
 * v-permission 细粒度权限指令，同时校验域内角色基线与个人 allow/deny 覆盖：
 *
 * - `v-permission="'problem.edit'"`：无权限时隐藏元素（可恢复，非销毁）。
 * - `v-permission="[...'discussion.moderate', 'blog.moderate']"`：默认须全部满足。
 * - `v-permission.any="[...]"`：任一满足即可。
 * - `v-permission.disable="'discussion.reply'"`：不隐藏，改为禁用并提示原因，
 *   适合输入框、按钮等需要保留占位的交互元素。
 *
 * 需要自定义降级 UI（例如讨论区回复框的暂停提示）时请使用
 * `<PermissionGuard>` 组件的 fallback 插槽。
 */
export const vPermission: Directive<HTMLElement, unknown> = {
  mounted(el, binding) {
    apply(el, binding)
  },
  updated(el, binding) {
    apply(el, binding)
  },
}

function apply(el: HTMLElement, binding: DirectiveBinding<unknown>) {
  const allowed = evaluate(binding)
  if (allowed) {
    el.classList.remove(DISPLAY_NONE)
    el.removeAttribute('disabled')
    el.removeAttribute('title')
    return
  }
  if (binding.modifiers.disable) {
    el.classList.add('v-permission-disabled')
    el.setAttribute('disabled', '')
    el.setAttribute(
      'title',
      i18n.global.t('permissions.deniedTooltip') as string,
    )
  } else {
    el.classList.add(DISPLAY_NONE)
  }
}
