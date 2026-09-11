import { computed, watch, type ComputedRef } from 'vue'
import { useRoute } from 'vue-router'
import { useAuthStore } from '../../features/auth/stores/auth'
import { roleLevel, outranks as roleOutranks } from './role-catalog'
import { useDomainStore } from './stores/domain'
import {
  effectivePermissions,
  resolvePermission,
  type PermissionOverrides,
} from './permission'
import {
  GLOBAL_DOMAIN_ID,
  type DomainKind,
  type DomainMembership,
  type DomainProfile,
  type DomainRole,
  type PermissionCode,
  type PermissionVerdict,
} from './types'

export type UseDomainReturn = {
  /** 当前域 ID：团队页为团队 UUID，全域页为 GLOBAL_DOMAIN_ID（`0`）。 */
  domainId: ComputedRef<string>
  kind: ComputedRef<DomainKind>
  isGlobal: ComputedRef<boolean>
  teamUuid: ComputedRef<string | undefined>
  profile: ComputedRef<DomainProfile | undefined>
  membership: ComputedRef<DomainMembership | undefined>
  /** 域内角色；未加载完成前按 guest 处理（后端仍是最终裁决者）。 */
  role: ComputedRef<DomainRole>
  roleLevel: ComputedRef<number>
  isAuthenticated: ComputedRef<boolean>
  /** 单权限判定（同时校验角色基线与个人 allow/deny 覆盖）。 */
  can: (code: PermissionCode) => boolean
  /** 判定细节：拒绝时能区分「角色不足」与「被管理员独立关闭」。 */
  verdict: (code: PermissionCode) => PermissionVerdict
  /** 当前用户是否严格高于目标角色（Admin 不能管理 SuperAdmin/Owner）。 */
  outranks: (target: DomainRole) => boolean
  /** 被覆盖禁用的权限集合，用于 UI 标注「已被管理员暂停」。 */
  deniedByOverride: ComputedRef<Set<PermissionCode>>
  /** 域感知路由前缀：全域为 ''，团队页为 '/team/:uuid'，个人页为 '/personal'。 */
  domainBase: ComputedRef<string>
  /** 把 '/problems' 映射为 '/problems' 或 '/team/:uuid/problems'。 */
  domainPath: (path: string) => string
  /**
   * 写请求 body 里使用的 domainId：根域为 undefined（走后端默认——
   * body 字段是严格 UUID，字面量 `0` 会被拒），团队/个人域为真实 UUID。
   * 查询参数两种写法后端都接受，列表查询用 domainId 即可。
   */
  apiDomainId: ComputedRef<string | undefined>
}

/**
 * 域感知上下文。所有域感知通用组件（题目/比赛/讨论/博客列表）都从这里
 * 取 domainId 与权限，页面组件不直接接收 domainId prop——全域页与团队页
 * 因此可以复用同一套组件，仅路由参数不同。
 *
 * 必须在组件 setup 内调用（依赖 useRoute）。
 */
export function useDomain(): UseDomainReturn {
  const route = useRoute()
  const store = useDomainStore()
  const auth = useAuthStore()

  const teamUuid = computed(() => {
    const value = route.params.teamUuid
    return typeof value === 'string' && value.length > 0 ? value : undefined
  })
  const metaKind = computed<DomainKind>(
    () => (route.meta.domainKind as DomainKind | undefined) ?? 'global',
  )
  const kind = computed<DomainKind>(() =>
    teamUuid.value ? 'team' : metaKind.value === 'personal' ? 'personal' : 'global',
  )
  const isGlobal = computed(() => kind.value === 'global')

  /**
   * 个人域的 domainId。后端暂无「查询我的个人域」端点，按约定与用户
   * UUID 一一对应；端点定稿后只需替换这一处实现。
   */
  const personalDomainId = computed(() => auth.user?.id ?? '')

  const domainId = computed(() =>
    teamUuid.value ?? (kind.value === 'personal' ? personalDomainId.value : GLOBAL_DOMAIN_ID),
  )

  const isAuthenticated = computed(() => auth.isAuthenticated)

  // 个人域：作者即 owner，无需请求；其余域切换时拉取档案与域内身份。
  watch(
    [domainId, kind],
    ([id, currentKind]) => {
      if (currentKind === 'personal') return
      void store.ensureProfile(id)
      if (isAuthenticated.value) void store.ensureMembership(id)
    },
    { immediate: true },
  )
  watch(isAuthenticated, (authenticated) => {
    if (authenticated && kind.value !== 'personal') {
      void store.ensureMembership(domainId.value)
    }
  })

  const profile = computed(() =>
    kind.value === 'personal'
      ? undefined
      : store.profileOf(domainId.value),
  )
  const membership = computed(() => {
    if (kind.value === 'personal' && isAuthenticated.value) {
      return {
        domainId: domainId.value,
        userId: auth.user?.id ?? '',
        role: 'owner' as DomainRole,
        allowPermissions: [],
        denyPermissions: [],
        loadedAt: '',
        derived: true,
      }
    }
    return store.membershipOf(domainId.value, auth.user?.id)
  })
  const role = computed<DomainRole>(() => membership.value?.role ?? 'guest')
  const roleLevelValue = computed(() => roleLevel(role.value))

  const overrides = computed<PermissionOverrides>(() => ({
    allow: membership.value?.allowPermissions,
    deny: membership.value?.denyPermissions,
  }))

  const deniedByOverride = computed(
    () =>
      effectivePermissions(role.value, overrides.value, {
        isAuthenticated: isAuthenticated.value,
      }).deniedByOverride,
  )

  function can(code: PermissionCode): boolean {
    return resolvePermission(code, role.value, overrides.value, {
      isAuthenticated: isAuthenticated.value,
    }).granted
  }

  function verdict(code: PermissionCode): PermissionVerdict {
    return resolvePermission(code, role.value, overrides.value, {
      isAuthenticated: isAuthenticated.value,
    })
  }

  function outranks(target: DomainRole): boolean {
    return roleOutranks(role.value, target)
  }

  const domainBase = computed(() =>
    teamUuid.value
      ? `/team/${teamUuid.value}`
      : kind.value === 'personal'
        ? '/personal'
        : '',
  )

  function domainPath(path: string): string {
    const suffix = path.startsWith('/') ? path : `/${path}`
    return `${domainBase.value}${suffix}`
  }

  const apiDomainId = computed<string | undefined>(() =>
    kind.value === 'global' ? undefined : domainId.value,
  )

  return {
    domainId,
    kind,
    isGlobal,
    teamUuid,
    profile,
    membership,
    role,
    roleLevel: roleLevelValue,
    isAuthenticated,
    can,
    verdict,
    outranks,
    deniedByOverride,
    domainBase,
    domainPath,
    apiDomainId,
  }
}
