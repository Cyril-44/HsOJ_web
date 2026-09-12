import { computed, type ComputedRef } from 'vue'
import { useRoute } from 'vue-router'
import { i18n } from '../i18n'
import { useDomainStore } from '../domain/stores/domain'

export type Breadcrumb = {
  key: string
  label: string
  to?: string
}

/** 分区 → {labelKey, 相对路径}；域前缀（/team/:uuid、/personal）自动拼接。 */
const SECTION_INDEX: Record<string, { labelKey: string; path: string }> = {
  home: { labelKey: 'nav.home', path: '/home' },
  problems: { labelKey: 'nav.problems', path: '/problems' },
  contests: { labelKey: 'nav.contests', path: '/contests' },
  discussions: { labelKey: 'nav.discussions', path: '/discussions' },
  blogs: { labelKey: 'nav.blogs', path: '/blogs' },
  submissions: { labelKey: 'nav.submissions', path: '/submissions' },
  teams: { labelKey: 'nav.teams', path: '/teams' },
  workspace: { labelKey: 'nav.workspace', path: '/workspace' },
  settings: { labelKey: 'nav.settings', path: '/settings' },
  admin: { labelKey: 'nav.admin', path: '/admin' },
  users: { labelKey: 'nav.users', path: '' },
}

/** 详情页第三段（动作）→ 文案 key。 */
const ACTION_LABELS: Record<string, string> = {
  new: 'common.create',
  edit: 'common.edit',
  submit: 'problem.submitCode',
  testdata: 'problem.testdata',
  grants: 'problem.grants',
  permissions: 'permissions.panelTitle',
  profile: 'profile.public',
  members: 'team.members',
  home: 'team.overview',
}

function domainBaseOf(segments: string[]): { base: string; offset: number; teamUuid?: string } {
  if (segments[0] === 'team' && segments[1]) {
    return { base: `/team/${segments[1]}`, offset: 2, teamUuid: segments[1] }
  }
  if (segments[0] === 'personal') {
    return { base: '/personal', offset: 1 }
  }
  return { base: '', offset: 0 }
}

/**
 * 面包屑：HsOJ > [团队名 | 我的创作] > 分区 > 详情 > 动作。
 * 前四层均为可点击链接，最后一段为纯文本。团队名从域档案缓存解析。
 */
export function useBreadcrumbs(): ComputedRef<Breadcrumb[]> {
  const route = useRoute()
  const domainStore = useDomainStore()

  return computed(() => {
    const t = (key: string) => i18n.global.t(key) as string
    const segments = route.path.split('/').filter(Boolean)
    const crumbs: Breadcrumb[] = [
      { key: 'app', label: t('common.appName'), to: '/home' },
    ]

    const { base, offset, teamUuid } = domainBaseOf(segments)
    const rest = segments.slice(offset)

    if (teamUuid) {
      const profile = domainStore.profileOf(teamUuid)
      crumbs.push({
        key: 'domain',
        label: profile?.name ?? String(teamUuid).slice(0, 8),
        to: `${base}/home`,
      })
    } else if (base === '/personal') {
      crumbs.push({
        key: 'domain',
        label: t('nav.personal'),
        to: '/personal/problems',
      })
    }

    const [section, detail, action] = rest
    if (section && SECTION_INDEX[section]) {
      const info = SECTION_INDEX[section]
      const indexTo = info.path ? `${base}${info.path}` : undefined
      crumbs.push({ key: `section-${section}`, label: t(info.labelKey), to: indexTo })
    }
    if (detail) {
      crumbs.push({ key: 'detail', label: detail })
    }
    if (action && ACTION_LABELS[action]) {
      crumbs.push({ key: `action-${action}`, label: t(ACTION_LABELS[action]) })
    }
    return crumbs
  })
}
