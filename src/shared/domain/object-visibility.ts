import type { DomainKind } from './types'

/**
 * 对象-域理念（产品规则重构版）：
 *
 * 1. 每个对象（题目/博客/讨论/比赛）都有一个**归属域**，由创建上下文
 *    决定且不可变：主题库→根域，团队页→团队域，个人页→个人域。
 * 2. **公开性由归属域推导，不由创建者选择**：
 *    根域=全站公开；团队域=域内可见；个人域=仅作者。
 * 3. 更大的域只能通过管理员「映像」（expose）看到更小域的对象；
 *    映像不改变归属——个人题目公开后仍显示在作者的出题中心，
 *    只是全站都可见了。
 */

export type VisibilityConcept = {
  /** 提交给后端的题目可见性（ProblemVisibility）。 */
  problemVisibility: 'public' | 'unlisted' | 'private'
  /** 提交给后端的博客可见性（PostVisibility）。 */
  postVisibility: 'public' | 'domain' | 'private'
  /** 提交给后端的比赛可见性（ContestRules.visibility）。 */
  contestVisibility: 'global' | 'domain'
  /** 面向用户的归属说明 i18n key。 */
  noticeKey: string
}

export function visibilityConceptFor(kind: DomainKind): VisibilityConcept {
  switch (kind) {
    case 'global':
      return {
        problemVisibility: 'public',
        postVisibility: 'public',
        contestVisibility: 'global',
        noticeKey: 'domain.notice.global',
      }
    case 'team':
      return {
        // 题目模型没有 domain 枚举：团队私有 = private + 域墙保护。
        problemVisibility: 'private',
        postVisibility: 'domain',
        contestVisibility: 'domain',
        noticeKey: 'domain.notice.team',
      }
    case 'personal':
      return {
        problemVisibility: 'private',
        postVisibility: 'private',
        contestVisibility: 'domain',
        noticeKey: 'domain.notice.personal',
      }
  }
}

/** 归属域 ID 规范化判定：`0`、零 UUID 与缺省都视为根域。 */
export function isRootDomainId(id: string | undefined | null): boolean {
  return !id || id === '0' || id === '00000000-0000-0000-0000-000000000000'
}

/**
 * 把（归属域, 可见性, 映像标志）翻译成用户可读的 i18n key：
 * 题目的 private 不再裸展示——团队域 private = 团队内可见，
 * 个人域 private = 仅作者可见，expose 后 = 全站可见（映像）。
 */
export function problemVisibilityLabelKey(options: {
  domainId?: string | null
  isGloballyExposed?: boolean | null
}): string {
  if (options.isGloballyExposed) return 'visibility.siteWideMirrored'
  if (isRootDomainId(options.domainId)) return 'visibility.public'
  return 'visibility.domainOwned'
}
