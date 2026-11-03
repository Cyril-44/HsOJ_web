import { describe, expect, it } from 'vitest'
import { recaptchaPolicy } from './recaptcha-policy'

describe('request CAPTCHA policy', () => {
  it.each([
    ['/problems/a', 'get', 'read'],
    ['/submissions/s/revisions/r/cases/c/previews', 'get', 'file_read'],
    ['/posts/a/comments', 'get', 'search'],
    ['/files/download-batch', 'post', 'file_download'],
    ['/drives/me/entries', 'post', 'file_write'],
    ['/drives/me/operations', 'post', 'file_write'],
    ['/drives/me/shares', 'post', 'file_write'],
    ['/drives/me/shares/share-id', 'patch', 'file_write'],
    ['/file-shares/capability-token/download', 'post', 'file_download'],
    ['/auth/password', 'patch', 'auth'],
    ['/auth/profile', 'patch', 'auth'],
    ['/domains/0/profile', 'patch', 'domain_admin'],
    ['/admin/users', 'get', 'search'],
    ['/admin/users/00000000-0000-4000-8000-000000000001', 'patch', 'admin'],
    ['/submissions', 'post', 'submission'],
    ['/submissions/1/rejudge', 'post', 'submission'],
    ['/problems/a/rejudge', 'post', 'submission'],
    ['/problems/a/testdata-revisions', 'post', 'problem_write'],
    ['/problems/a/testdata/files/1/preview', 'get', 'file_read'],
    ['/problems/a/files', 'post', 'problem_write'],
    ['/files', 'post', 'file_write'],
    ['/files/upload', 'post', 'file_write'],
    ['/testcases/1', 'delete', 'problem_write'],
    ['/contests/1/register', 'post', 'contest_submission'],
    ['/teams/join-by-uuid', 'post', 'team_join'],
    ['/teams/1/members', 'post', 'team_write'],
    ['/posts/a/comments', 'post', 'comment_publish'],
    ['/posts/a/revisions/1/restore', 'post', 'content_publish'],
    ['/comments/1', 'delete', 'comment_publish'],
    ['/discussion-posts/1', 'patch', 'discussion_publish'],
    ['/discussions/1/posts', 'post', 'discussion_publish'],
  ])('%s %s requires v3 / %s', (path, method, action) => {
    expect(recaptchaPolicy(path, method)).toBe(action)
  })
  it.each([
    '/auth/me',
    '/domains/0',
    '/domains/0/me',
    '/admin/logs',
    '/admin/translate/tasks',
    '/submissions',
    '/files/1/raw', // 类别不明：由文件 api 按类别显式传入
  ])('leaves ordinary reads alone: %s', (path) => {
    expect(recaptchaPolicy(path, 'get')).toBeNull()
  })
  it('does not assign policies to unrelated paths', () => {
    expect(recaptchaPolicy('/unknown', 'post')).toBeNull()
  })
  // 登录与注册使用 V2：token 由页面组件显式提供，本表返回 null。
  it.each(['/auth/login', '/auth/register', '/auth/refresh', '/auth/logout'])(
    'stays out of the http layer (page-level or background): %s',
    (path) => {
      expect(recaptchaPolicy(path, 'post')).toBeNull()
    },
  )
})
