import { describe, expect, it } from 'vitest'
import { canAssignProblemPermissions, canManageProblem } from './can-manage'
import type { ProblemDetail } from './types'

describe('problem capabilities', () => {
  const member = { id: 'member', role: 'user' }
  it('allows a team editor to edit without exposing permission assignment', () => {
    const problem = {
      ownerId: 'author',
      permissions: { edit: true, assignPermissions: false },
    } as ProblemDetail
    expect(canManageProblem(problem, member)).toBe(true)
    expect(canAssignProblemPermissions(problem, member)).toBe(false)
  })
  it('uses the server decision when personal and team grants conflict', () => {
    const problem = {
      ownerId: 'author',
      permissions: { edit: false, assignPermissions: false },
      grants: [
        {
          subjectKind: 'user',
          subjectId: 'member',
          permission: 'edit',
          effect: 'allow',
        },
      ],
    } as ProblemDetail
    expect(canManageProblem(problem, member)).toBe(false)
  })
  it('reserves assignment for the author and administrators', () => {
    const problem = { ownerId: 'author' } as ProblemDetail
    expect(
      canAssignProblemPermissions(problem, { id: 'author', role: 'user' }),
    ).toBe(true)
    expect(
      canAssignProblemPermissions(problem, { id: 'admin', role: 'admin' }),
    ).toBe(true)
    expect(canAssignProblemPermissions(problem, member)).toBe(false)
  })
})
