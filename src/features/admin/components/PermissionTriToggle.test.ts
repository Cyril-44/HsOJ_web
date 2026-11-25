import { describe, expect, it } from 'vitest'
import {
  keyToTriToggleValue,
  nextTriToggleValue,
  resolveTriKnobPosition,
  resolveTriTrackTone,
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

  it('prioritizes default for track color even when defaultEffective is mixed', () => {
    expect(resolveTriTrackTone('default')).toBe('default')
    expect(resolveTriTrackTone('allow')).toBe('allow')
    expect(resolveTriTrackTone('deny')).toBe('deny')
    expect(resolveTriTrackTone('mixed')).toBe('mixed')
  })

  it('symmetrically merges Allow with Allow(Default) and Deny with Deny(Default) (Option B)', () => {
    expect(nextTriToggleValue('default', { defaultEffective: 'allow' })).toBe('deny')
    expect(nextTriToggleValue('deny', { defaultEffective: 'allow' })).toBe('default')

    expect(nextTriToggleValue('default', { defaultEffective: 'deny' })).toBe('allow')
    expect(nextTriToggleValue('allow', { defaultEffective: 'deny' })).toBe('default')

    // Legacy redundant overrides step out of redundancy cleanly
    expect(nextTriToggleValue('allow', { defaultEffective: 'allow' })).toBe('deny')
    expect(nextTriToggleValue('deny', { defaultEffective: 'deny' })).toBe('allow')
  })

  it('retains mixed in the click cycle when allowKeepMixed is enabled', () => {
    expect(
      nextTriToggleValue('mixed', {
        defaultEffective: 'allow',
        allowKeepMixed: true,
      }),
    ).toBe('default')
    expect(
      nextTriToggleValue('default', {
        defaultEffective: 'allow',
        allowKeepMixed: true,
      }),
    ).toBe('deny')
    expect(
      nextTriToggleValue('deny', {
        defaultEffective: 'allow',
        allowKeepMixed: true,
      }),
    ).toBe('mixed')

    expect(
      nextTriToggleValue('mixed', {
        defaultEffective: 'deny',
        allowKeepMixed: true,
      }),
    ).toBe('default')
    expect(
      nextTriToggleValue('default', {
        defaultEffective: 'deny',
        allowKeepMixed: true,
      }),
    ).toBe('allow')
    expect(
      nextTriToggleValue('allow', {
        defaultEffective: 'deny',
        allowKeepMixed: true,
      }),
    ).toBe('mixed')

    expect(
      nextTriToggleValue('mixed', {
        defaultEffective: 'mixed',
        allowKeepMixed: true,
      }),
    ).toBe('default')
    expect(
      nextTriToggleValue('default', {
        defaultEffective: 'mixed',
        allowKeepMixed: true,
      }),
    ).toBe('allow')
    expect(
      nextTriToggleValue('allow', {
        defaultEffective: 'mixed',
        allowKeepMixed: true,
      }),
    ).toBe('deny')
    expect(
      nextTriToggleValue('deny', {
        defaultEffective: 'mixed',
        allowKeepMixed: true,
      }),
    ).toBe('mixed')
  })

  it('maps keyboard arrows according to symmetric Option B merge and supports revert', () => {
    expect(keyToTriToggleValue('ArrowRight', { defaultEffective: 'allow' })).toBe('default')
    expect(keyToTriToggleValue('ArrowLeft', { defaultEffective: 'allow' })).toBe('deny')
    expect(keyToTriToggleValue('ArrowLeft', { defaultEffective: 'deny' })).toBe('default')
    expect(keyToTriToggleValue('ArrowRight', { defaultEffective: 'deny' })).toBe('allow')
    expect(keyToTriToggleValue('u', { initialValue: 'mixed' })).toBe('mixed')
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
