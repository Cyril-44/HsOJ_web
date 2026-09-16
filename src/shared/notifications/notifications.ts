import { customRef, readonly, ref } from 'vue'
import { i18n } from '../i18n'

export type NoticeKind = 'success' | 'error' | 'info' | 'warning'
export type Notice = { id: number; message: string; kind: NoticeKind }
const items = ref<Notice[]>([])
const timers = new Map<
  number,
  { timer?: ReturnType<typeof setTimeout>; remaining: number; started: number }
>()
let nextId = 0
export const notifications = readonly(items)

export function dismissNotification(id: number) {
  clearTimeout(timers.get(id)?.timer)
  timers.delete(id)
  items.value = items.value.filter((item) => item.id !== id)
}
export function pauseNotification(id: number) {
  const state = timers.get(id)
  if (!state || state.timer === undefined) return
  clearTimeout(state.timer)
  state.timer = undefined
  state.remaining = Math.max(0, state.remaining - (Date.now() - state.started))
}
export function resumeNotification(id: number) {
  const state = timers.get(id)
  if (!state || state.timer !== undefined) return
  state.started = Date.now()
  state.timer = setTimeout(() => dismissNotification(id), state.remaining)
}
export function notify(message: string, kind: NoticeKind = 'info') {
  if (!message.trim()) return
  const id = ++nextId
  // Bound both the stack and its timers during bursts of failures.
  if (items.value.length >= 5) dismissNotification(items.value[0].id)
  items.value.push({ id, message, kind })
  timers.set(id, { remaining: kind === 'error' ? 8000 : 4500, started: 0 })
  resumeNotification(id)
  return id
}

/** Preserve page error state while showing every assignment, including repeated failures. */
export function useNotificationMessage(kind: NoticeKind, translate = false) {
  let value = ''
  return customRef<string>((track, trigger) => ({
    get() {
      track()
      return value
    },
    set(next) {
      value = next
      if (next) notify(translate && i18n.global.te(next) ? i18n.global.t(next) : next, kind)
      trigger()
    },
  }))
}
