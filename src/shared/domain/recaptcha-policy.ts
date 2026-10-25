/**
 * API 层集中式 V3 验证码策略——唯一的「哪个请求需要哪个 action」清单。
 *
 * http 拦截器与裸 fetch/XHR 传输（文件上传）在发送时查询此表并静默注入
 * X-Recaptcha-Token；页面与组件完全不感知验证码。仅两处例外由调用方
 * 显式覆盖（URL 无法判断文件类别）：文件下载对 assets 跳过、对
 * testdata/userdata 传 file_download。
 *
 * 登录与注册使用 V2 交互验证：页面内嵌 V2 组件并自带 token，
 * 本表对 /auth/login 返回 null。
 */
export function recaptchaPolicy(path: string, method: string): string | null {
  path = path.split(/[?#]/, 1)[0] ?? path
  const root = path.split('/')[1]
  const verb = method.toLowerCase()

  if (verb === 'get') return readRecaptchaPolicy(path)
  if (path === '/files/download-batch') return 'file_download'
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
  const actions: Record<string, string> = {
    admin: 'admin',
    files: 'file_write',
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
  return actions[root] ?? null
}

/** Only business content is protected; session bootstrap and live polling stay quiet. */
export function readRecaptchaPolicy(path: string): string | null {
  if (path === '/domains/0') return null
  if (/^\/submissions\/[^/]+\/revisions\/[^/]+\/cases\/[^/]+\/previews$/.test(path)) return 'file_read'
  if (/^\/problems\/[^/]+\/testdata\/files\/[^/]+\/preview$/.test(path))
    return 'file_read'
  if (/^\/drives\/me\/files\/[^/]+\/raw$/.test(path)) return 'file_download'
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
