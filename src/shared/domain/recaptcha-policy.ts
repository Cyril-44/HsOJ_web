export type RecaptchaPolicy = { version: 'v2' | 'v3'; action: string }

/** Frontend policy: only sensitive auth writes use v2; other protected operations use v3. */
export function recaptchaPolicy(
  path: string,
  method: string,
): RecaptchaPolicy | null {
  const root = path.split('/')[1]
  if (root === 'admin') return { version: 'v3', action: 'admin' }
  if (!['post', 'put', 'patch', 'delete'].includes(method.toLowerCase()))
    return null
  if (root === 'auth') {
    // Session management is cookie-bearer and runs in the background
    // (the 401 retry fires refresh automatically): demanding an
    // interactive checkbox here pops the fullscreen challenge modal at
    // arbitrary times and any dismissal logs the user out.
    if (/^\/auth\/(refresh|logout)(?:\/|$)/.test(path)) return null
    return { version: 'v2', action: 'auth' }
  }
  if (/^\/posts\/[^/]+\/comments(?:\/|$)/.test(path)) {
    return { version: 'v3', action: 'comment_publish' }
  }
  if (path.startsWith('/teams/join'))
    return { version: 'v3', action: 'team_join' }
  const actions: Record<string, string> = {
    drives: 'file_write',
    domains: 'domain_admin',
    problems: 'problem_write',
    testcases: 'problem_write',
    submissions: 'submission',
    contests: 'contest_submission',
    teams: 'team_write',
    posts: 'content_publish',
    comments: 'comment_publish',
    discussions: 'discussion_publish',
    'discussion-posts': 'discussion_publish',
    clipboard: 'content_publish',
  }
  return actions[root] ? { version: 'v3', action: actions[root] } : null
}
