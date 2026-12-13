<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref } from 'vue'
import { NPopover } from 'naive-ui'

withDefaults(
  defineProps<{
    title: string
    message: string
    confirmLabel?: string
    cancelLabel?: string
    danger?: boolean
    compact?: boolean
  }>(),
  { confirmLabel: '', cancelLabel: '', danger: false },
)
const emit = defineEmits<{ confirm: []; cancel: [] }>()
const open = ref(false)
const trigger = ref<HTMLElement | null>(null)
const popoverTarget = computed<HTMLElement | string>(
  () =>
    (trigger.value?.closest(
      'dialog[open], [role="dialog"][aria-modal="true"]',
    ) as HTMLElement | null) || 'body',
)
const cancelButton = ref<HTMLButtonElement | null>(null)
const anchor = ref({ x: 0, y: 0 })

/** Existing click handlers may call show() directly; explicit click targets are preferred. */
function show(target?: HTMLElement | Event | { x: number; y: number }) {
  if (
    target &&
    !(target instanceof HTMLElement) &&
    !(target instanceof Event)
  ) {
    trigger.value = null
    anchor.value = target
    open.value = true
    void nextTick(() => cancelButton.value?.focus({ preventScroll: true }))
    return
  }
  const eventTarget =
    target instanceof Event
      ? target.currentTarget instanceof HTMLElement
        ? target.currentTarget
        : target.target instanceof HTMLElement
          ? target.target
          : null
      : target instanceof HTMLElement
        ? target
        : null
  trigger.value =
    eventTarget ||
    (document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null)
  const rect = trigger.value?.getBoundingClientRect()
  anchor.value = rect
    ? { x: rect.right, y: rect.bottom }
    : { x: window.innerWidth / 2, y: window.innerHeight / 2 }
  open.value = true
  void nextTick(() => cancelButton.value?.focus({ preventScroll: true }))
}

function close(confirmed = false, restoreFocus = true) {
  if (!open.value) return
  open.value = false
  if (confirmed) emit('confirm')
  else emit('cancel')
  if (restoreFocus) trigger.value?.focus({ preventScroll: true })
}
function onShowChange(value: boolean) {
  if (!value && open.value) close(false, false)
  else open.value = value
}
function onPopoverKeydown(event: KeyboardEvent) {
  if (event.key !== 'Escape') return
  event.preventDefault()
  event.stopPropagation()
  close()
}

onBeforeUnmount(() => {
  if (open.value) emit('cancel')
})
defineExpose({ show })
</script>

<template>
  <NPopover
    :show="open"
    trigger="manual"
    placement="bottom-end"
    :flip="true"
    :x="anchor.x"
    :y="anchor.y"
    :to="popoverTarget"
    raw
    @update:show="onShowChange"
    @clickoutside="close(false, false)"
  >
    <template #trigger
      ><span aria-hidden="true" class="manual-anchor"
    /></template>
    <div
      class="confirm-popover"
      :class="{ 'is-danger': danger, compact }"
      role="dialog"
      :aria-label="title"
      @keydown="onPopoverKeydown"
    >
      <strong>{{ title }}</strong>
      <p>{{ message }}</p>
      <div class="confirm-actions">
        <button
          ref="cancelButton"
          type="button"
          class="cancel"
          @click="close()"
        >
          {{ cancelLabel || $t('common.cancel') }}
        </button>
        <button type="button" class="confirm" @click.stop="close(true)">
          {{ confirmLabel || $t('common.confirm') }}
        </button>
      </div>
    </div>
  </NPopover>
</template>

<style scoped>
.manual-anchor {
  position: fixed;
  width: 1px;
  height: 1px;
  pointer-events: none;
}
.confirm-popover {
  width: min(360px, calc(100vw - 24px));
  padding: 14px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--surface);
  color: inherit;
  box-shadow: 0 10px 32px #0003;
}
.confirm-popover.compact {
  width: min(300px, 78vw);
  overflow-wrap: anywhere;
}
.confirm-popover p {
  margin: 8px 0 14px;
  color: var(--muted);
  line-height: 1.45;
}
.confirm-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
.confirm-actions button {
  padding: 6px 11px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: transparent;
  color: inherit;
  cursor: pointer;
}
.confirm-actions .cancel {
  color: var(--primary);
}
.confirm-actions .confirm:hover,
.confirm-actions .confirm:focus-visible {
  border-color: var(--danger, #c33);
  color: var(--danger, #c33);
}
</style>
