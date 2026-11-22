import { describe, expect, it } from 'vitest'
import { blogContext } from './content-context'

describe('blogContext', () => {
  it('derives latest PostVisibility values for site, team, and personal workspaces', () => {
    expect(blogContext('site', false)).toEqual({
      postVisibility: 'public',
      noticeKey: 'domain.notice.global',
    })
    expect(blogContext('team', false)).toEqual({
      postVisibility: 'team',
      noticeKey: 'domain.notice.team',
    })
    expect(blogContext('site', true)).toEqual({
      postVisibility: 'private',
      noticeKey: 'domain.notice.individual',
    })
    expect(blogContext('team', true)).toEqual({
      postVisibility: 'private',
      noticeKey: 'domain.notice.individual',
    })
  })
})
