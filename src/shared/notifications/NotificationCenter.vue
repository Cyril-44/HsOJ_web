<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import IconButton from '../components/IconButton.vue'
import {
  notifications,
  dismissNotification,
  pauseNotification,
  resumeNotification,
} from './notifications'
function resumeAfterHover(event: MouseEvent, id: number) {
  if (!(event.currentTarget as HTMLElement).contains(document.activeElement))
    resumeNotification(id)
}
const icons = { success: '✓', error: '!', info: 'i', warning: '!' }
const center = ref<HTMLElement | null>(null)
let dialogObserver: MutationObserver | undefined
function isPopoverOpen(element: HTMLElement) {
  try {
    return element.matches(':popover-open')
  } catch {
    return false
  }
}
function raiseCenter() {
  const element = center.value as (HTMLElement & { showPopover?: () => void; hidePopover?: () => void }) | null
  if (!element?.showPopover || !('popover' in element)) return
  try {
    if (isPopoverOpen(element)) element.hidePopover?.()
    element.showPopover()
  } catch {
    // Older browsers keep the fixed-position fallback below.
  }
}
onMounted(() => {
  syncHost()
  dialogObserver = new MutationObserver(syncHost)
  dialogObserver.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['open'] })
})
onBeforeUnmount(() => dialogObserver?.disconnect())
function syncHost() {
  const element = center.value as (HTMLElement & { showPopover?: () => void; hidePopover?: () => void }) | null
  if (!element) return
  const dialogs = document.querySelectorAll('dialog[open]')
  const target = dialogs.length ? dialogs[dialogs.length - 1] : document.body
  if (element.parentElement !== target) target.append(element)
  if (target !== document.body) {
    if (isPopoverOpen(element)) element.hidePopover?.()
    element.removeAttribute('popover')
  } else {
    element.setAttribute('popover', 'manual')
    raiseCenter()
  }
}
function resumeIfOutside(event: FocusEvent, id: number) {
  if (
    !(event.currentTarget as HTMLElement).matches(':hover') &&
    !(event.currentTarget as HTMLElement).contains(
      event.relatedTarget as Node | null,
    )
  )
    resumeNotification(id)
}
</script>

<template>
  <Teleport to="body">
    <div
      ref="center"
      class="notification-center"
      popover="manual"
      :aria-label="$t('toast.region')"
      aria-live="polite"
      aria-relevant="additions"
    >
      <TransitionGroup
        name="notice"
        tag="div"
        class="notification-stack"
      >
        <article
          v-for="notice in notifications"
          :key="notice.id"
          class="notification-card"
          :class="`notification-${notice.kind}`"
          :role="notice.kind === 'error' ? 'alert' : 'status'"
          aria-atomic="true"
          tabindex="0"
          @mouseenter="pauseNotification(notice.id)"
          @mouseleave="resumeAfterHover($event, notice.id)"
          @focusin="pauseNotification(notice.id)"
          @focusout="resumeIfOutside($event, notice.id)"
        >
          <span
            class="notification-icon"
            aria-hidden="true"
          >{{
            icons[notice.kind]
          }}</span>
          <div class="notification-copy">
            <strong>{{ $t(`toast.${notice.kind}`) }}</strong>
            <p>{{ notice.message }}</p>
          </div>
          <IconButton
            class="notification-close"
            :label="$t('toast.close')"
            @click="dismissNotification(notice.id)"
          />
        </article>
      </TransitionGroup>
    </div>
  </Teleport>
</template>

<style scoped>
.notification-center {
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  position: fixed;
  inset: auto;
  top: max(20px, env(safe-area-inset-top));
  right: max(20px, env(safe-area-inset-right));
  z-index: 100000;
  width: min(380px, calc(100vw - 32px));
  pointer-events: none;
}
.notification-stack {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.notification-card {
  --notice-color: var(--primary);
  display: flex;
  align-items: flex-start;
  gap: 9px;
  padding: 9px 11px 9px 12px;
  width: 100%;
  border: 1px solid var(--border);
  border-left: 3px solid var(--notice-color);
  border-radius: 7px;
  background: var(--surface-raised);
  color: var(--text);
  box-shadow:
    0 12px 36px #00000020,
    0 2px 8px #0000000a;
  pointer-events: auto;
}
.notification-success {
  --notice-color: #22a06b;
}
.notification-error {
  --notice-color: #e5484d;
}
.notification-warning {
  --notice-color: #c58312;
}
.notification-icon {
  display: grid;
  place-items: center;
  flex: none;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  background: color-mix(in srgb, var(--notice-color) 12%, transparent);
  color: var(--notice-color);
  font-weight: 700;
}
.notification-copy {
  flex: 1;
  min-width: 0;
}
.notification-copy strong {
  font-size: 15px;
  font-weight: 650;
}
.notification-copy p {
  margin: 2px 0 0;
  font-size: 13px;
  line-height: 1.4;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
  max-height: 35vh;
  overflow-y: auto;
}
.notification-card:focus-visible,
.notification-close:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: 3px;
}
.notice-enter-active {
  transition:
    opacity 240ms ease,
    transform 320ms cubic-bezier(0.2, 0.8, 0.2, 1);
}
.notice-leave-active {
  position: absolute;
  transition:
    opacity 180ms ease,
    transform 220ms ease;
}
.notice-move {
  transition: transform 280ms cubic-bezier(0.2, 0.8, 0.2, 1);
}
.notice-enter-from,
.notice-leave-to {
  opacity: 0;
  transform: translateX(24px) scale(0.97);
}
@media (max-width: 480px) {
  .notification-center {
    top: max(12px, env(safe-area-inset-top));
    right: 16px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .notice-enter-active,
  .notice-leave-active,
  .notice-move {
    transition: none;
  }
}
</style>
