export function requiresReasonConfirmation(buttonClass = ''): boolean {
  return buttonClass.includes('danger')
}

export function resolveDirectActionReason(
  autoReason: string,
  actionLabel: string,
): string {
  return autoReason.trim() || actionLabel.trim()
}

export function resolveConfirmedActionReason(
  inputReason: string,
  autoReason: string,
): string {
  return inputReason.trim() || autoReason.trim()
}
