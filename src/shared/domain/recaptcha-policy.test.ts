import { describe, expect, it } from 'vitest'
import { recaptchaPolicy } from './recaptcha-policy'

describe('request CAPTCHA policy', () => {
  it.each([
    ['/drives/me/nodes', 'post', 'v3', 'file_write'],
    ['/drives/me/nodes/1', 'delete', 'v3', 'file_write'],
    ['/auth/login', 'post', 'v2', 'auth'],
    ['/auth/password', 'patch', 'v2', 'auth'],
    ['/domains/0/profile', 'patch', 'v3', 'domain_admin'],
    ['/admin/users', 'get', 'v3', 'admin'],
    ['/submissions', 'post', 'v3', 'submission'],
    ['/submissions/1/rejudge', 'post', 'v3', 'submission'],
    ['/problems/a/testdata-revisions', 'post', 'v3', 'problem_write'],
    ['/testcases/1', 'delete', 'v3', 'problem_write'],
    ['/contests/1/register', 'post', 'v3', 'contest_submission'],
    ['/teams/join-by-uuid', 'post', 'v3', 'team_join'],
    ['/teams/1/members', 'post', 'v3', 'team_write'],
    ['/posts/a/comments', 'post', 'v3', 'comment_publish'],
    ['/posts/a/revisions/1/restore', 'post', 'v3', 'content_publish'],
    ['/comments/1', 'delete', 'v3', 'comment_publish'],
    ['/discussion-posts/1', 'patch', 'v3', 'discussion_publish'],
    ['/discussions/1/posts', 'post', 'v3', 'discussion_publish'],
  ])('%s %s uses %s / %s', (path, method, version, action) => {
    expect(recaptchaPolicy(path, method)).toEqual({ version, action })
  })
  it.each([
    '/auth/me',
    '/domains/0/me',
    '/submissions',
    '/problems/a',
    '/posts/a/comments',
  ])('leaves ordinary reads alone: %s', (path) => {
    expect(recaptchaPolicy(path, 'get')).toBeNull()
  })
  it('does not assign policies to unrelated paths', () => {
    expect(recaptchaPolicy('/unknown', 'post')).toBeNull()
  })
  it.each(['/auth/refresh', '/auth/logout'])(
    'never demands an interactive checkbox for session management: %s',
    (path) => {
      expect(recaptchaPolicy(path, 'post')).toBeNull()
    },
  )
})
