import type { DomainKind } from '../shared/domain/types'

export type RouteMeta = {
  title: string
  authRequired?: boolean
  workspaceRequired?: boolean
  /** 当前路由所属的域作用域；缺省视为全域。 */
  domainKind?: DomainKind
}
