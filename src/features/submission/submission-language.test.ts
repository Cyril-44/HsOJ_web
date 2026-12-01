import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  clearPreferredSubmissionLanguage,
  loadPreferredSubmissionLanguage,
  preferredSubmissionLanguageKey,
  savePreferredSubmissionLanguage,
} from './submission-language'

function createMemoryStorage(): Storage {
  const store = new Map<string, string>()
  return {
    get length() {
      return store.size
    },
    clear: () => store.clear(),
    getItem: (key: string) => store.get(key) ?? null,
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    removeItem: (key: string) => {
      store.delete(key)
    },
    setItem: (key: string, value: string) => {
      store.set(key, value)
    },
  }
}

describe('submission preferred language storage', () => {
  let storage: Storage

  beforeEach(() => {
    storage = createMemoryStorage()
    vi.stubGlobal('localStorage', storage)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('isolates remembered submission language per user and anonymous scope', () => {
    expect(savePreferredSubmissionLanguage('user-a', '  cpp/20  ')).toBe(true)
    expect(savePreferredSubmissionLanguage(undefined, 'python/3')).toBe(true)

    expect(loadPreferredSubmissionLanguage('user-a')).toBe('cpp/20')
    expect(loadPreferredSubmissionLanguage('user-b')).toBeNull()
    expect(loadPreferredSubmissionLanguage(undefined)).toBe('python/3')
    expect(preferredSubmissionLanguageKey('user-a')).toBe(
      'oj.submission-language-v1:user-a',
    )
    expect(preferredSubmissionLanguageKey(undefined)).toBe(
      'oj.submission-language-v1:anonymous',
    )
  })

  it('rejects empty values and clears stored preferences cleanly', () => {
    expect(savePreferredSubmissionLanguage('user-a', '   ')).toBe(false)
    expect(loadPreferredSubmissionLanguage('user-a')).toBeNull()

    storage.setItem(preferredSubmissionLanguageKey('user-a'), '   ')
    expect(loadPreferredSubmissionLanguage('user-a')).toBeNull()

    savePreferredSubmissionLanguage('user-a', 'cpp/17')
    clearPreferredSubmissionLanguage('user-a')
    expect(loadPreferredSubmissionLanguage('user-a')).toBeNull()
  })
})
