const LANGUAGE_PREF_PREFIX = 'oj.submission-language-v1:'

/** 按账号隔离的默认提交语言存储键。 */
export function preferredSubmissionLanguageKey(
  userId: string | undefined,
): string {
  const scope = userId?.trim() || 'anonymous'
  return `${LANGUAGE_PREF_PREFIX}${scope}`
}

/** 读取用户上次提交使用的语言引用（不可用时返回 null）。 */
export function loadPreferredSubmissionLanguage(
  userId: string | undefined,
): string | null {
  if (typeof localStorage === 'undefined') return null
  try {
    const raw = localStorage.getItem(preferredSubmissionLanguageKey(userId))
    const trimmed = raw?.trim()
    return trimmed ? trimmed : null
  } catch {
    return null
  }
}

/** 保存用户上次成功提交的语言引用。 */
export function savePreferredSubmissionLanguage(
  userId: string | undefined,
  languageRef: string,
): boolean {
  const trimmed = languageRef.trim()
  if (typeof localStorage === 'undefined' || !trimmed) return false
  try {
    localStorage.setItem(preferredSubmissionLanguageKey(userId), trimmed)
    return true
  } catch {
    return false
  }
}

/** 清除当前账号保存的提交语言偏好。 */
export function clearPreferredSubmissionLanguage(
  userId: string | undefined,
): void {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.removeItem(preferredSubmissionLanguageKey(userId))
  } catch {
    // Ignore storage access errors in restricted environments.
  }
}
