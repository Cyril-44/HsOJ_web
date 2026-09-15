export type RecaptchaPolicy = { version: 'v2' | 'v3'; action: string }

/** Mirrors OpenAPI and the inherited policies documented by the Go API. */
export function recaptchaPolicy(
  path: string,
  method: string,
): RecaptchaPolicy | null {
  const root = path.split('/')[1]
  if (root === 'admin') return { version: 'v2', action: 'admin' }
  if (!['post', 'put', 'patch', 'delete'].includes(method.toLowerCase()))
    return null
  if (root === 'auth' || root === 'domains') {
    return { version: 'v2', action: root === 'auth' ? 'auth' : 'domain_admin' }
  }
  if (/^\/posts\/[^/]+\/comments(?:\/|$)/.test(path)) {
    return { version: 'v3', action: 'comment_publish' }
  }
  if (path.startsWith('/teams/join'))
    return { version: 'v3', action: 'team_join' }
  const actions: Record<string, string> = {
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
