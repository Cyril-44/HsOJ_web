import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { dismissNotification, notifications, notify, pauseNotification, resumeNotification, useNotificationMessage } from './notifications'

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  for (const item of [...notifications.value]) dismissNotification(item.id)
  vi.useRealTimers()
})
describe('notification lifecycle', () => {
  it('auto dismisses success and gives errors longer to read', () => {
    notify('Saved', 'success'); notify('Failed', 'error')
    vi.advanceTimersByTime(4500)
    expect(notifications.value.map(n => n.message)).toEqual(['Failed'])
    vi.advanceTimersByTime(3500)
    expect(notifications.value).toHaveLength(0)
  })
  it('pauses and resumes the remaining lifetime', () => {
    const id = notify('Saved', 'success')!
    vi.advanceTimersByTime(2000)
    pauseNotification(id)
    vi.advanceTimersByTime(20000)
    expect(notifications.value).toHaveLength(1)
    resumeNotification(id)
    vi.advanceTimersByTime(2499)
    expect(notifications.value).toHaveLength(1)
    vi.advanceTimersByTime(1)
    expect(notifications.value).toHaveLength(0)
  })
  it('shows repeated messages and retains error state without notifying resets', () => {
    const message = useNotificationMessage('error')
    message.value = 'Failed'; message.value = 'Failed'
    expect(notifications.value).toHaveLength(2)
    expect(message.value).toBe('Failed')
    message.value = ''
    expect(notifications.value).toHaveLength(2)
  })
  it('caps the stack and clears timers when manually dismissed', () => {
    for (let i = 0; i < 12; i++) notify(`Message ${i}`)
    expect(notifications.value).toHaveLength(5)
    expect(vi.getTimerCount()).toBe(5)
    for (const item of [...notifications.value]) dismissNotification(item.id)
    expect(vi.getTimerCount()).toBe(0)
  })
})
