/**
 * Default action hints for transports before verification is configured.
 * The public server catalog in recaptcha-settings owns operation selection,
 * enabled flags and versions. Login/register V2 widgets supply their tokens;
 * asset transports explicitly pass null to preserve their exemption.
 */
export function recaptchaPolicy(path: string, method: string): string | null {
  path = path.split(/[?#]/, 1)[0] ?? path
  const root = path.split('/')[1]
  const verb = method.toLowerCase()

  if (verb === 'get') return readRecaptchaPolicy(path)
  if (path === '/files/download-batch') return 'file_download'
  if (/^\/file-shares\/[^/]+\/download$/.test(path)) return 'file_download'
  if (!['post', 'put', 'patch', 'delete'].includes(verb)) return null
  if (/^\/problems\/[^/]+\/rejudge$/.test(path)) return 'submission'
  if (root === 'auth') {
    // login/register 的 V2 token 由页面组件提供；refresh/logout 是后台
    // cookie 操作。
    if (/^\/auth\/(login|register|refresh|logout)(?:\/|$)/.test(path))
      return null
    return 'auth'
  }
  if (/^\/posts\/[^/]+\/comments(?:\/|$)/.test(path)) return 'comment_publish'
  if (path.startsWith('/teams/join')) return 'team_join'
  if (path === '/problem-banks' && verb === 'post') return 'problem_write'
  const actions: Record<string, string> = {
    admin: 'admin',
    files: 'file_write',
    drives: 'file_write',
    domains: 'domain_admin',
    problems: 'problem_write',
    testcases: 'problem_write',
    submissions: 'submission',
    contests: 'contest_submission',
    'contest-invitations': 'contest_submission',
    teams: 'team_write',
    posts: 'content_publish',
    comments: 'comment_publish',
    discussions: 'discussion_publish',
    'discussion-posts': 'discussion_publish',
    clipboard: 'content_publish',
  }
  return actions[root] ?? null
}

/** Only business content is protected; session bootstrap and live polling stay quiet. */
export function readRecaptchaPolicy(path: string): string | null {
  if (path === '/domains/0') return null
  if (
    /^\/submissions\/[^/]+\/revisions\/[^/]+\/cases\/[^/]+\/previews$/.test(
      path,
    )
  )
    return 'file_read'
  if (/^\/problems\/[^/]+\/testdata\/files\/[^/]+\/preview$/.test(path))
    return 'file_read'
  if (/^\/admin\/users(?:\/|$)/.test(path)) return 'search'
  if (
    /^\/(problems|posts|discussions|contests|teams|domains|users|tags|problem-banks)$/.test(
      path,
    ) ||
    /\/(search|members|users|comments|posts|files)$/.test(path)
  )
    return 'search'
  if (
    /^\/(problems|posts|discussions|contests|teams|domains|users)\//.test(
      path,
    ) &&
    !/\/(me|scoreboard)$/.test(path)
  )
    return 'read'
  return null
}
