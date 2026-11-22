import { describe, expect, it } from 'vitest'
import {
  requiresReasonConfirmation,
  resolveConfirmedActionReason,
  resolveDirectActionReason,
} from './reason-action'

describe('ReasonAction confirmation rules', () => {
  it('skips secondary confirmation for non-danger buttons', () => {
    expect(requiresReasonConfirmation()).toBe(false)
    expect(requiresReasonConfirmation('primary')).toBe(false)
    expect(requiresReasonConfirmation('secondary')).toBe(false)
    expect(
      requiresReasonConfirmation('primary editor-action editor-action--publish'),
    ).toBe(false)
    expect(requiresReasonConfirmation('secondary editor-action')).toBe(false)
    expect(
      requiresReasonConfirmation('sitewide-button sitewide-enabled'),
    ).toBe(false)
    expect(
      requiresReasonConfirmation('secondary-action compact-action'),
    ).toBe(false)
  })

  it('requires secondary confirmation for danger buttons', () => {
    expect(requiresReasonConfirmation('danger')).toBe(true)
    expect(requiresReasonConfirmation('danger small-button')).toBe(true)
    expect(
      requiresReasonConfirmation('secondary editor-action editor-action--danger'),
    ).toBe(true)
    expect(
      requiresReasonConfirmation(
        'secondary-action compact-action compact-action--danger',
      ),
    ).toBe(true)
    expect(requiresReasonConfirmation('management-button danger-action')).toBe(
      true,
    )
    expect(
      requiresReasonConfirmation('revoke-selected revoke-selected--danger'),
    ).toBe(true)
    expect(
      requiresReasonConfirmation('revoke-button revoke-button--danger'),
    ).toBe(true)
  })

  it('resolves direct reasons from autoReason with actionLabel fallback', () => {
    expect(resolveDirectActionReason('保存并发布', '发布')).toBe('保存并发布')
    expect(resolveDirectActionReason('  ', '应用变更')).toBe('应用变更')
    expect(resolveDirectActionReason('', '')).toBe('')
  })

  it('keeps blank-reason guard for confirmed danger actions without autoReason', () => {
    expect(resolveConfirmedActionReason('  ', '')).toBe('')
    expect(resolveConfirmedActionReason('  Suspend account  ', '')).toBe(
      'Suspend account',
    )
    expect(resolveConfirmedActionReason('', '撤回帖子')).toBe('撤回帖子')
    expect(resolveConfirmedActionReason('自定义原因', '撤回帖子')).toBe(
      '自定义原因',
    )
  })
})
