export type TriToggleValue = 'default' | 'deny' | 'allow' | 'mixed'
export type TriToggleDefaultEffective = 'allow' | 'deny' | 'mixed' | 'unknown'
export type TriKnobPosition = 'left' | 'center' | 'right'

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

export function nextTriToggleValue(
  current: TriToggleValue,
): 'default' | 'allow' | 'deny' {
  if (current === 'mixed' || current === 'default') return 'allow'
  if (current === 'allow') return 'deny'
  return 'default'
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
