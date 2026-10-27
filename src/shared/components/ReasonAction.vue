<script setup lang="ts">
import { computed, nextTick, ref, useId, watch, watchEffect } from 'vue'
import type { CSSProperties } from 'vue'

const props = withDefaults(
  defineProps<{
    actionLabel: string
    autoReason: string
    /** 附加到按钮的样式类（primary/secondary/danger/small-button/side-action…）。 */
    buttonClass?: string
    disabled?: boolean
  }>(),
  {
    buttonClass: 'primary',
    disabled: false,
  },
)

const emit = defineEmits<{
  run: [reason: string]
}>()

const isReasonPanelOpen = ref(false)
const useManualReason = ref(false)
const manualReason = ref('')
const panelStyle = ref<CSSProperties>({})
const root = ref<HTMLElement | null>(null)
const trigger = ref<HTMLButtonElement | null>(null)
const panel = ref<HTMLElement | null>(null)
const panelId = useId()
const panelTarget = ref<HTMLElement | string>('body')

const selectedReason = computed(() =>
  useManualReason.value ? manualReason.value.trim() : props.autoReason,
)

function updatePosition() {
  if (!trigger.value) return
  const rectangle = trigger.value.getBoundingClientRect()
  const width = Math.min(430, document.documentElement.clientWidth - 24)
  panelStyle.value = {
    position: 'fixed',
    top: `${rectangle.bottom + 8}px`,
    left: `${Math.max(12, Math.min(rectangle.right - width, document.documentElement.clientWidth - width - 12))}px`,
    width: `${width}px`,
  }
}

function closePanel(restoreFocus = false) {
  isReasonPanelOpen.value = false
  if (restoreFocus) trigger.value?.focus()
}

function toggleReasonPanel() {
  if (isReasonPanelOpen.value) return closePanel()
  if (!manualReason.value) manualReason.value = props.autoReason
  panelTarget.value =
    (root.value?.closest('dialog[open]') as HTMLElement) || 'body'
  updatePosition()
  isReasonPanelOpen.value = true
  void nextTick(() => {
    if (isReasonPanelOpen.value) panel.value?.focus({ preventScroll: true })
  })
}

function isInside(target: EventTarget | null) {
  return (
    target instanceof Node &&
    (root.value?.contains(target) || panel.value?.contains(target))
  )
}

watchEffect((onCleanup) => {
  if (!isReasonPanelOpen.value) return
  let frame = 0
  const reposition = () => {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(updatePosition)
  }
  const dismissOutside = (event: Event) => {
    if (!isInside(event.target)) closePanel()
  }
  const dismissOnBlur = (event: FocusEvent) => {
    if (
      event.relatedTarget &&
      isInside(event.target) &&
      !isInside(event.relatedTarget)
    )
      closePanel()
  }
  const onKeydown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      closePanel(true)
    }
  }
  const onWindowBlur = () => closePanel()
  window.addEventListener('blur', onWindowBlur)
  document.addEventListener('pointerdown', dismissOutside, true)
  document.addEventListener('focusin', dismissOutside, true)
  document.addEventListener('focusout', dismissOnBlur, true)
  document.addEventListener('keydown', onKeydown)
  window.addEventListener('scroll', reposition, true)
  window.addEventListener('resize', reposition)
  onCleanup(() => {
    cancelAnimationFrame(frame)
    window.removeEventListener('blur', onWindowBlur)
    document.removeEventListener('pointerdown', dismissOutside, true)
    document.removeEventListener('focusin', dismissOutside, true)
    document.removeEventListener('focusout', dismissOnBlur, true)
    document.removeEventListener('keydown', onKeydown)
    window.removeEventListener('scroll', reposition, true)
    window.removeEventListener('resize', reposition)
  })
})
watch(
  () => props.disabled,
  (disabled) => {
    if (disabled) closePanel()
  },
)

function handleManualReasonChange(event: Event) {
  if ((event.target as HTMLInputElement).checked && !manualReason.value)
    manualReason.value = props.autoReason
}

function run() {
  if (!props.disabled) {
    closePanel()
    emit('run', selectedReason.value || props.autoReason)
  }
}
</script>

<template>
  <div ref="root" class="reason-action">
    <div class="split-button-group">
      <button
        :class="buttonClass"
        type="button"
        :disabled="disabled"
        @click="run"
      >
        {{ actionLabel }}
      </button>
      <button
        ref="trigger"
        :class="[buttonClass, 'reason-caret']"
        type="button"
        :disabled="disabled"
        :aria-expanded="isReasonPanelOpen"
        :aria-controls="panelId"
        aria-haspopup="dialog"
        :aria-label="$t('reasonAction.configureReason')"
        @click="toggleReasonPanel"
      >
        <span aria-hidden="true">▾</span>
      </button>
    </div>

    <Teleport :to="panelTarget">
      <div
        v-if="isReasonPanelOpen"
        :id="panelId"
        ref="panel"
        role="dialog"
        :aria-label="$t('reasonAction.title')"
        tabindex="-1"
        class="reason-panel card"
        :style="panelStyle"
      >
        <div class="field-label">
          {{ $t('reasonAction.title') }}
        </div>
        <p class="reason-preview">
          {{ $t('reasonAction.automatic') }}: {{ autoReason }}
        </p>
        <label class="checkbox-label">
          <input
            v-model="useManualReason"
            type="checkbox"
            @change="handleManualReasonChange"
          />
          {{ $t('reasonAction.useManual') }}
        </label>
        <textarea
          v-model="manualReason"
          rows="3"
          maxlength="2048"
          :disabled="!useManualReason"
          :placeholder="$t('reasonAction.placeholder')"
        />
        <div class="button-row">
          <button class="secondary" type="button" @click="closePanel(true)">
            {{ $t('common.confirm') }}
          </button>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.reason-panel {
  max-height: calc(100dvh - 24px);
  overflow-y: auto;
}
</style>
