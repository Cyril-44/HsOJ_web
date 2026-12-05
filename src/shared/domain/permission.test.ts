import { describe, expect, it } from 'vitest'
import {
  buildPermissionUpdate,
  effectivePermissions,
  hasSitePermission,
  isDiscussionShutDown,
  mergePermissionOverrides,
  resolvePermission,
} from './permission'

describe('resolvePermission', () => {
  it('拒绝未登录用户的一切权限（anonymous）', () => {
    const verdict = resolvePermission(
      'blog.view',
      'owner',
      {},
      {
        isAuthenticated: false,
      },
    )
    expect(verdict).toEqual({
      code: 'blog.view',
      granted: false,
      source: 'anonymous',
    })
  })

  it('按角色基线放行成员浏览博客', () => {
    expect(
      resolvePermission('blog.view', 'member', {}, { isAuthenticated: true }),
    ).toEqual({ code: 'blog.view', granted: true, source: 'role' })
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

  it('普通成员默认无 team.manage，超管有', () => {
    expect(
      resolvePermission(
        'team.manage',
        'member',
        {},
        { isAuthenticated: true },
      ).granted,
    ).toBe(false)
    expect(
      resolvePermission(
        'team.manage',
        'super_admin',
        {},
        {
          isAuthenticated: true,
        },
      ).granted,
    ).toBe(true)
  })
})

describe('hasSitePermission', () => {
  it('honors explicit site grants and keeps deny precedence', () => {
    expect(hasSitePermission(['problem.manage_all'], [], 'problem.manage_all')).toBe(true)
    expect(hasSitePermission(['problem.manage_all'], ['problem.manage_all'], 'problem.manage_all')).toBe(false)
    expect(hasSitePermission([], [], 'problem.manage_all')).toBe(false)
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

describe('mergePermissionOverrides', () => {
  it('keeps empty global arrays neutral while combining team-local overrides', () => {
    expect(
      mergePermissionOverrides(
        { allow: [], deny: [] },
        { allow: ['team.manage'], deny: ['blog.create'] },
      ),
    ).toEqual({ allow: ['team.manage'], deny: ['blog.create'] })
  })

  it('lets a team-local allow replace a global deny', () => {
    expect(
      mergePermissionOverrides(
        { deny: ['blog.create'] },
        { allow: ['blog.create'] },
      ),
    ).toEqual({ allow: ['blog.create'], deny: [] })
  })

  it('lets a team-local deny replace a global allow', () => {
    expect(
      mergePermissionOverrides(
        { allow: ['blog.create'] },
        { deny: ['blog.create'] },
      ),
    ).toEqual({ allow: [], deny: ['blog.create'] })
  })

  it('keeps deny precedence when both decisions occur in one scope', () => {
    expect(
      mergePermissionOverrides({ allow: ['blog.create'], deny: ['blog.create'] }),
    ).toEqual({ allow: [], deny: ['blog.create'] })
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
        'blog.moderate': 'inherit',
      },
      { allow: ['blog.moderate'] },
    )
    expect(update).toEqual({
      userId: 'u1',
      deny: ['discussion.reply', 'discussion.create'],
      allow: ['blog.create'],
      clear: ['blog.moderate'],
    })
  })
})

describe('isDiscussionShutDown', () => {
  it('发帖与跟帖同时被禁才视为关停', () => {
    expect(isDiscussionShutDown({ deny: ['discussion.reply'] })).toBe(false)
    expect(
      isDiscussionShutDown({ deny: ['discussion.reply', 'discussion.create'] }),
    ).toBe(true)
  })
})
