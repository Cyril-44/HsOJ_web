import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  clearSubmissionDraft,
  loadSubmissionDraft,
  saveSubmissionDraft,
  submissionDraftKey,
} from './submission-draft'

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

describe('submission local draft storage', () => {
  let storage: Storage

  beforeEach(() => {
    storage = createMemoryStorage()
    vi.stubGlobal('localStorage', storage)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('stores only the current language and code per user and problem slug', () => {
    expect(
      saveSubmissionDraft('user-a', 'a-plus-b', {
        languageRef: 'cpp/17',
        source: 'int main() { return 0; }',
      }),
    ).toBe(true)

    expect(loadSubmissionDraft('user-a', 'a-plus-b')).toMatchObject({
      languageRef: 'cpp/17',
      source: 'int main() { return 0; }',
    })

    // Switching language overwrites the single entry rather than storing every language.
    saveSubmissionDraft('user-a', 'a-plus-b', {
      languageRef: 'python/3',
      source: 'print(sum(map(int, input().split())))',
    })
    expect(loadSubmissionDraft('user-a', 'a-plus-b')).toMatchObject({
      languageRef: 'python/3',
      source: 'print(sum(map(int, input().split())))',
    })
    expect(storage.length).toBe(1)

    // Isolated across accounts.
    expect(loadSubmissionDraft('user-b', 'a-plus-b')).toBeNull()
  })

  it('preserves partnerSource for dual-source communication problems', () => {
    saveSubmissionDraft('user-a', 'comm-dual', {
      languageRef: 'cpp/20',
      source: '// A',
      partnerSource: '// B',
    })
    expect(loadSubmissionDraft('user-a', 'comm-dual')).toMatchObject({
      languageRef: 'cpp/20',
      source: '// A',
      partnerSource: '// B',
    })
  })

  it('ignores corrupted entries and clears cleanly', () => {
    storage.setItem(submissionDraftKey('user-a', 'broken'), '{not-json')
    expect(loadSubmissionDraft('user-a', 'broken')).toBeNull()
    storage.setItem(
      submissionDraftKey('user-a', 'missing-lang'),
      JSON.stringify({ languageRef: '', source: 'abc' }),
    )
    expect(loadSubmissionDraft('user-a', 'missing-lang')).toBeNull()

    saveSubmissionDraft('user-a', 'temp', {
      languageRef: 'go',
      source: 'package main',
    })
    clearSubmissionDraft('user-a', 'temp')
    expect(loadSubmissionDraft('user-a', 'temp')).toBeNull()
  })
})
