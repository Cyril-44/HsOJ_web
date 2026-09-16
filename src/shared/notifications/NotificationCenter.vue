<script setup lang="ts">
import {
  notifications,
  dismissNotification,
  pauseNotification,
  resumeNotification,
} from './notifications'
function resumeAfterHover(event: MouseEvent, id: number) {
  if (!(event.currentTarget as HTMLElement).contains(document.activeElement)) resumeNotification(id)
}
const icons = { success: '✓', error: '!', info: 'i', warning: '!' }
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
      class="notification-center"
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
          <button
            type="button"
            class="notification-close"
            :aria-label="$t('toast.close')"
            @click="dismissNotification(notice.id)"
          >
            ×
          </button>
        </article>
      </TransitionGroup>
    </div>
  </Teleport>
</template>

<style scoped>
.notification-center {
  position: fixed;
  top: max(20px, env(safe-area-inset-top));
  right: max(20px, env(safe-area-inset-right));
  z-index: 10000;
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
  gap: 12px;
  padding: 17px 14px 17px 17px;
  width: 100%;
  border: 1px solid var(--border);
  border-left: 3px solid var(--notice-color);
  border-radius: 14px;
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
  width: 28px;
  height: 28px;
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
  font-size: 13px;
  font-weight: 650;
}
.notification-copy p {
  margin: 5px 0 0;
  font-size: 13px;
  line-height: 1.6;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
  max-height: 35vh;
  overflow-y: auto;
}
.notification-close {
  display: grid;
  place-items: center;
  flex: none;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--muted);
  cursor: pointer;
  font-size: 21px;
}
.notification-close:hover {
  background: var(--surface-muted);
  color: var(--text);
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
