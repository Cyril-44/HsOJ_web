import { describe, expect, it } from 'vitest'
import {
  nextTriToggleValue,
  resolveTriKnobPosition,
  triToggleStateLabelKey,
} from './permission-tri-toggle'

describe('permission-tri-toggle', () => {
  it('places default knob according to defaultEffective state', () => {
    expect(resolveTriKnobPosition('default', 'allow')).toBe('right')
    expect(resolveTriKnobPosition('default', 'deny')).toBe('left')
    expect(resolveTriKnobPosition('default', 'mixed')).toBe('center')
    expect(resolveTriKnobPosition('default', 'unknown')).toBe('center')
  })

  it('places manual deny left, manual allow right, and mixed center', () => {
    expect(resolveTriKnobPosition('deny', 'allow')).toBe('left')
    expect(resolveTriKnobPosition('allow', 'deny')).toBe('right')
    expect(resolveTriKnobPosition('mixed', 'allow')).toBe('center')
  })

  it('cycles states predictably on click', () => {
    expect(nextTriToggleValue('default')).toBe('allow')
    expect(nextTriToggleValue('allow')).toBe('deny')
    expect(nextTriToggleValue('deny')).toBe('default')
    expect(nextTriToggleValue('mixed')).toBe('allow')
  })

  it('resolves descriptive i18n keys for every state', () => {
    expect(triToggleStateLabelKey('default', 'allow')).toBe(
      'workspaceUpdates.defaultAllow',
    )
    expect(triToggleStateLabelKey('default', 'deny')).toBe(
      'workspaceUpdates.defaultDeny',
    )
    expect(triToggleStateLabelKey('default', 'mixed')).toBe(
      'workspaceUpdates.defaultMixed',
    )
    expect(triToggleStateLabelKey('default', 'unknown')).toBe(
      'permissions.inherit',
    )
    expect(triToggleStateLabelKey('allow', 'deny')).toBe('permissions.allow')
    expect(triToggleStateLabelKey('deny', 'allow')).toBe('permissions.deny')
    expect(triToggleStateLabelKey('mixed', 'allow')).toBe(
      'workspaceUpdates.mixed',
    )
  })
})
