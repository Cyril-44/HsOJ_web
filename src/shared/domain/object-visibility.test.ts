import { describe, expect, it } from 'vitest'
import { visibilityConceptFor } from './object-visibility'

describe('visibilityConceptFor（公开性由归属域推导）', () => {
  it('根域创建：全站公开，不可选择', () => {
    const concept = visibilityConceptFor('global')
    expect(concept.problemVisibility).toBe('public')
    expect(concept.postVisibility).toBe('public')
    expect(concept.contestVisibility).toBe('global')
  })

  it('团队域创建：域内可见', () => {
    const concept = visibilityConceptFor('team')
    expect(concept.problemVisibility).toBe('private')
    expect(concept.postVisibility).toBe('domain')
    expect(concept.contestVisibility).toBe('domain')
  })

  it('个人域创建：仅作者可见', () => {
    const concept = visibilityConceptFor('personal')
    expect(concept.problemVisibility).toBe('private')
    expect(concept.postVisibility).toBe('private')
    expect(concept.contestVisibility).toBe('domain')
  })
})
