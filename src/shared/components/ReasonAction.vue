<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { NPopover } from 'naive-ui'
import {
  requiresReasonConfirmation,
  resolveConfirmedActionReason,
  resolveDirectActionReason,
} from './reason-action'

const props = withDefaults(
  defineProps<{
    actionLabel: string
    autoReason: string
    /** CSS class for the action trigger (primary/secondary/danger/etc.). */
    buttonClass?: string
    disabled?: boolean
    ariaPressed?: boolean
  }>(),
  { buttonClass: 'primary', disabled: false },
)
const emit = defineEmits<{ run: [reason: string] }>()
const requiresConfirmation = computed(() =>
  requiresReasonConfirmation(props.buttonClass),
)
const open = ref(false)
const reason = ref('')
const input = ref<HTMLInputElement | null>(null)
const trigger = ref<HTMLButtonElement | null>(null)
const popoverTarget = computed<HTMLElement | string>(
  () =>
    (trigger.value?.closest(
      'dialog[open], [role="dialog"][aria-modal="true"]',
    ) as HTMLElement | null) || 'body',
)
const selectedReason = computed(() =>
  resolveConfirmedActionReason(reason.value, props.autoReason),
)
const directReason = computed(() =>
  resolveDirectActionReason(props.autoReason, props.actionLabel),
)

watch(requiresConfirmation, (required) => {
  if (!required) open.value = false
})

async function onShow(value: boolean) {
  open.value = value
  if (!value) return
  reason.value = props.autoReason
  await nextTick()
  input.value?.focus({ preventScroll: true })
  input.value?.select()
}

function close(restoreFocus = false) {
  open.value = false
  if (restoreFocus) trigger.value?.focus({ preventScroll: true })
}
function runDirect() {
  if (props.disabled || !directReason.value) return
  emit('run', directReason.value)
}
function submit() {
  if (props.disabled || !selectedReason.value) return
  const value = selectedReason.value
  close()
  emit('run', value)
}
</script>

<template>
  <NPopover
    v-if="requiresConfirmation"
    :show="open"
    trigger="click"
    placement="bottom-end"
    :flip="true"
    :to="popoverTarget"
    :disabled="disabled"
    raw
    @update:show="onShow"
    @clickoutside="close()"
  >
    <template #trigger>
      <button
        ref="trigger"
        :class="buttonClass"
        type="button"
        :disabled="disabled"
        :aria-expanded="open"
        :aria-pressed="ariaPressed"
        aria-haspopup="dialog"
        @click="reason = autoReason"
      >
        {{ actionLabel }}
      </button>
    </template>
    <form
      class="reason-panel is-danger"
      role="dialog"
      :aria-label="$t('reasonAction.title')"
      @submit.prevent="submit"
    >
      <input
        ref="input"
        v-model="reason"
        type="text"
        maxlength="2048"
        :aria-label="$t('reasonAction.title')"
        :placeholder="$t('reasonAction.placeholder')"
        @keydown.esc.stop.prevent="close(true)"
      />
      <button
        class="reason-submit"
        type="submit"
        :aria-label="$t('reasonAction.submit')"
      >
        <span aria-hidden="true">↵</span>
      </button>
      <button
        class="reason-cancel"
        type="button"
        :aria-label="$t('common.cancel')"
        @click="close(true)"
      >
        ×
      </button>
    </form>
  </NPopover>
  <button
    v-else
    ref="trigger"
    :class="buttonClass"
    type="button"
    :disabled="disabled"
    :aria-pressed="ariaPressed"
    @click="runDirect"
  >
    {{ actionLabel }}
  </button>
</template>

<style scoped>
.reason-panel {
  display: flex;
  align-items: center;
  gap: 6px;
  width: min(360px, calc(100vw - 24px));
  padding: 6px;
  border: 1px solid var(--border);
  border-radius: 9px;
  background: var(--surface);
  color: inherit;
  box-shadow: 0 8px 28px #0003;
}
.reason-panel input {
  min-width: 0;
  flex: 1;
  padding: 7px 9px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--surface);
  color: inherit;
}
.reason-panel button {
  flex: none;
  width: 32px;
  height: 32px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: inherit;
  cursor: pointer;
  font-size: 1.1rem;
}
.reason-panel .reason-submit {
  background: var(--surface-muted, #8882);
  color: inherit;
}
.reason-panel .reason-submit:hover,
.reason-panel .reason-submit:focus-visible {
  background: var(--danger, #c33);
  color: white;
}
.reason-panel.is-danger .reason-submit:hover,
.reason-panel.is-danger .reason-submit:focus-visible {
  background: var(--danger, #c33);
  color: white;
}
.reason-panel .reason-cancel {
  color: var(--primary);
}
.reason-panel .reason-cancel:hover {
  background: var(--surface-hover, #8882);
}
</style>
