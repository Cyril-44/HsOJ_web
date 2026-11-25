export type TriToggleValue = 'default' | 'deny' | 'allow' | 'mixed'
export type TriToggleDefaultEffective = 'allow' | 'deny' | 'mixed' | 'unknown'
export type TriKnobPosition = 'left' | 'center' | 'right'

export type TriToggleCycleOptions = {
  defaultEffective?: TriToggleDefaultEffective
  allowKeepMixed?: boolean
}

export function resolveTriKnobPosition(
  value: TriToggleValue,
  defaultEffective: TriToggleDefaultEffective = 'unknown',
): TriKnobPosition {
  if (value === 'deny') return 'left'
  if (value === 'allow') return 'right'
  if (value === 'mixed') return 'center'
  if (defaultEffective === 'deny') return 'left'
  if (defaultEffective === 'allow') return 'right'
  return 'center'
}

/**
 * 颜色优先看是否 Default：无论默认生效是 allow、deny 还是 mixed，
 * 只要当前值为 default，滑轨始终不上色；仅手动 allow/deny 或非默认 mixed 才上色。
 */
export function resolveTriTrackTone(
  value: TriToggleValue,
): 'default' | 'deny' | 'allow' | 'mixed' {
  return value
}

export function buildTriToggleCycle(
  options: TriToggleCycleOptions = {},
): TriToggleValue[] {
  const defaultEffective = options.defaultEffective ?? 'unknown'
  const allowKeepMixed = Boolean(options.allowKeepMixed)
  let base: TriToggleValue[]
  if (defaultEffective === 'allow') {
    base = ['default', 'deny']
  } else if (defaultEffective === 'deny') {
    base = ['default', 'allow']
  } else {
    base = ['default', 'allow', 'deny']
  }
  return allowKeepMixed ? ['mixed', ...base] : base
}

export function nextTriToggleValue(
  current: TriToggleValue,
  options: TriToggleCycleOptions = {},
): TriToggleValue {
  const cycle = buildTriToggleCycle(options)
  const index = cycle.indexOf(current)
  if (index >= 0) {
    return cycle[(index + 1) % cycle.length]
  }
  // 兼容历史库中与角色默认重复的冗余覆盖：点击后切向相反方向并收敛进合并周期。
  const defaultEffective = options.defaultEffective ?? 'unknown'
  if (current === 'allow' && defaultEffective === 'allow') return 'deny'
  if (current === 'deny' && defaultEffective === 'deny') return 'allow'
  return cycle[0]
}

export function keyToTriToggleValue(
  key: string,
  options: {
    defaultEffective?: TriToggleDefaultEffective
    initialValue?: TriToggleValue
  } = {},
): TriToggleValue | null {
  const defaultEffective = options.defaultEffective ?? 'unknown'
  if (key === 'ArrowLeft') {
    return defaultEffective === 'deny' ? 'default' : 'deny'
  }
  if (key === 'ArrowRight') {
    return defaultEffective === 'allow' ? 'default' : 'allow'
  }
  if (key === 'Backspace' || key === '0') {
    return 'default'
  }
  if ((key === 'u' || key === 'U') && options.initialValue) {
    return options.initialValue
  }
  return null
}

export function triToggleStateLabelKey(
  value: TriToggleValue,
  defaultEffective: TriToggleDefaultEffective = 'unknown',
): string {
  switch (value) {
    case 'allow':
      return 'permissions.allow'
    case 'deny':
      return 'permissions.deny'
    case 'mixed':
      return 'workspaceUpdates.mixed'
    default:
      if (defaultEffective === 'allow') return 'workspaceUpdates.defaultAllow'
      if (defaultEffective === 'deny') return 'workspaceUpdates.defaultDeny'
      if (defaultEffective === 'mixed') return 'workspaceUpdates.defaultMixed'
      return 'permissions.inherit'
  }
}
