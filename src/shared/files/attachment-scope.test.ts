import { describe, expect, it } from 'vitest'
import { attachmentCollectionPath, attachmentPath } from './attachment-scope'

const id = '00000000-0000-4000-8000-000000000001'

describe('scoped attachment routes', () => {
  it('keeps published and draft problem attachments in separate namespaces', () => {
    expect(attachmentCollectionPath({ slug: 'sum' })).toBe('/problems/sum/attachments')
    expect(attachmentCollectionPath({ slug: 'sum', editor: true })).toBe('/problems/sum/attachments')
    expect(attachmentPath(id, { slug: 'sum', editor: true })).toBe('/problems/sum/editor/attachments/' + id)
  })

  it('uses the contest problem attachment collection', () => {
    expect(attachmentCollectionPath({ contestId: 'winter-1', problemLabel: 'A' })).toBe('/contests/winter-1/problems/A/attachments')
  })

  it('encodes scope segments and rejects invalid file ids', () => {
    expect(attachmentPath(id, { slug: 'round one' })).toBe('/problems/round%20one/attachments/' + id)
    expect(() => attachmentPath('../sum', { slug: 'sum' })).toThrow()
  })
})
