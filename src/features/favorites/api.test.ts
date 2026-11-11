import { describe, expect, it } from 'vitest'
import { classifyFavoritePath, isSafeFavoritePath } from './api'

describe('favorite destinations', () => {
  it('allows same-site application routes with ordinary queries and anchors', () => {
    expect(isSafeFavoritePath('/blogs?q=practice#recent')).toBe(true)
    expect(isSafeFavoritePath('/submissions/temporary/new')).toBe(true)
    expect(isSafeFavoritePath('/blogs#code')).toBe(true)
  })

  it('rejects external, capability, and credential-bearing destinations', () => {
    for (const path of [
      '//example.com/page',
      '/%2F%2Fexample.com/page',
      '/%2e%2e/file-shares/token',
      '/team/abc/contest-invitations/secret',
      '/submissions/temporary/new?fork=00000000-0000-4000-8000-000000000001',
      '/blogs?access_token=secret',
      '/blogs?redirect=%2Fhome',
      '/blogs#token=secret',
      '/blogs?jwt=%ZZ',
    ])
      expect(isSafeFavoritePath(path), path).toBe(false)
  })

  it('classifies supported same-origin routes', () => {
    expect(classifyFavoritePath('/problems/abc')).toBe('problem')
    expect(classifyFavoritePath('/blogs/abc')).toBe('blog')
    expect(classifyFavoritePath('/discussions/abc')).toBe('discussion')
    expect(classifyFavoritePath('/team/abc/home')).toBe('team')
    expect(classifyFavoritePath('/submissions/abc')).toBe('submission')
  })
})
