<script setup lang="ts">
import { computed, ref } from 'vue'
import type { CSSProperties } from 'vue'

const props = withDefaults(
  defineProps<{
    actionLabel: string
    autoReason: string
    buttonClass?: 'primary' | 'secondary' | 'danger' | 'small-button'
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

const selectedReason = computed(() =>
  useManualReason.value ? manualReason.value.trim() : props.autoReason,
)

function toggleReasonPanel(event: MouseEvent) {
  isReasonPanelOpen.value = !isReasonPanelOpen.value
  if (isReasonPanelOpen.value) {
    const rectangle = (
      event.currentTarget as HTMLElement
    ).getBoundingClientRect()
    const width = Math.min(430, window.innerWidth - 24)
    panelStyle.value = {
      position: 'fixed',
      top: `${Math.min(rectangle.bottom + 8, window.innerHeight - 260)}px`,
      left: `${Math.max(12, Math.min(rectangle.right - width, window.innerWidth - width - 12))}px`,
      width: `${width}px`,
    }
  }
  if (isReasonPanelOpen.value && !manualReason.value)
    manualReason.value = props.autoReason
}

function handleManualReasonChange(event: Event) {
  if ((event.target as HTMLInputElement).checked && !manualReason.value)
    manualReason.value = props.autoReason
}

function run() {
  if (!props.disabled) emit('run', selectedReason.value || props.autoReason)
}
</script>

<template>
  <div class="reason-action">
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
        :class="[buttonClass, 'reason-caret']"
        type="button"
        :disabled="disabled"
        :aria-expanded="isReasonPanelOpen"
        :aria-label="$t('reasonAction.configureReason')"
        @click="toggleReasonPanel"
      >
        <span aria-hidden="true">▾</span>
      </button>
    </div>

    <Teleport to="body">
      <div
        v-if="isReasonPanelOpen"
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
          >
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
          <button
            class="secondary"
            type="button"
            @click="isReasonPanelOpen = false"
          >
            {{ $t('common.confirm') }}
          </button>
        </div>
      </div>
    </Teleport>
  </div>
</template>
