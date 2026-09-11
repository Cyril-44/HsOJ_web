import { describe, expect, it } from 'vitest'
import {
  buildPermissionUpdate,
  effectivePermissions,
  isDiscussionShutDown,
  resolvePermission,
} from './permission'
import { canCreateInDomainKind } from './role-catalog'

describe('canCreateInDomainKind（域种类对象创建规则）', () => {
  it('根域与团队域允许四类对象；个人域禁止讨论', () => {
    for (const kind of ['global', 'team'] as const) {
      expect(canCreateInDomainKind(kind, 'problem.create')).toBe(true)
      expect(canCreateInDomainKind(kind, 'contest.create')).toBe(true)
      expect(canCreateInDomainKind(kind, 'discussion.create')).toBe(true)
      expect(canCreateInDomainKind(kind, 'blog.create')).toBe(true)
    }
    expect(canCreateInDomainKind('personal', 'discussion.create')).toBe(false)
    expect(canCreateInDomainKind('personal', 'blog.create')).toBe(true)
    expect(canCreateInDomainKind('personal', 'problem.create')).toBe(true)
    expect(canCreateInDomainKind('personal', 'contest.create')).toBe(true)
  })
})

describe('resolvePermission', () => {
  it('拒绝未登录用户的一切权限（anonymous）', () => {
    const verdict = resolvePermission('problem.view', 'owner', {}, {
      isAuthenticated: false,
    })
    expect(verdict).toEqual({ code: 'problem.view', granted: false, source: 'anonymous' })
  })

  it('按角色基线放行成员浏览题目', () => {
    expect(
      resolvePermission('problem.view', 'member', {}, { isAuthenticated: true }),
    ).toEqual({ code: 'problem.view', granted: true, source: 'role' })
  })

  it('deny 覆盖优先于 allow 覆盖', () => {
    const verdict = resolvePermission(
      'discussion.reply',
      'member',
      { allow: ['discussion.reply'], deny: ['discussion.reply'] },
      { isAuthenticated: true },
    )
    expect(verdict).toEqual({
      code: 'discussion.reply',
      granted: false,
      source: 'override',
    })
  })

  it('管理员独立关闭跟帖权限后，成员基线被覆盖拒绝', () => {
    const verdict = resolvePermission(
      'discussion.reply',
      'member',
      { deny: ['discussion.reply'] },
      { isAuthenticated: true },
    )
    expect(verdict.granted).toBe(false)
    expect(verdict.source).toBe('override')
  })

  it('普通成员默认无 domain.manage，超管有', () => {
    expect(
      resolvePermission('domain.manage', 'member', {}, { isAuthenticated: true })
        .granted,
    ).toBe(false)
    expect(
      resolvePermission('domain.manage', 'super_admin', {}, {
        isAuthenticated: true,
      }).granted,
    ).toBe(true)
  })
})

describe('effectivePermissions', () => {
  it('合并基线与覆盖，标注被 deny 的位', () => {
    const { granted, deniedByOverride } = effectivePermissions(
      'member',
      { deny: ['discussion.reply'], allow: ['problem.create'] },
      { isAuthenticated: true },
    )
    expect(granted.has('discussion.view')).toBe(true)
    expect(granted.has('discussion.reply')).toBe(false)
    expect(granted.has('problem.create')).toBe(true)
    expect(deniedByOverride.has('discussion.reply')).toBe(true)
  })
})

describe('buildPermissionUpdate', () => {
  it('三态草稿映射为 allow/deny/clear，仅清理已有覆盖', () => {
    const update = buildPermissionUpdate(
      'u1',
      {
        'discussion.reply': 'deny',
        'discussion.create': 'deny',
        'blog.create': 'allow',
        'problem.edit': 'inherit',
      },
      { allow: ['problem.edit'] },
    )
    expect(update).toEqual({
      userId: 'u1',
      deny: ['discussion.reply', 'discussion.create'],
      allow: ['blog.create'],
      clear: ['problem.edit'],
    })
  })
})

describe('isDiscussionShutDown', () => {
  it('发帖与跟帖同时被禁才视为关停', () => {
    expect(
      isDiscussionShutDown({ deny: ['discussion.reply'] }),
    ).toBe(false)
    expect(
      isDiscussionShutDown({ deny: ['discussion.reply', 'discussion.create'] }),
    ).toBe(true)
  })
})
