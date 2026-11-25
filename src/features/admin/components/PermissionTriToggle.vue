<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  keyToTriToggleValue,
  nextTriToggleValue,
  resolveTriKnobPosition,
  resolveTriTrackTone,
  triToggleStateLabelKey,
  type TriToggleDefaultEffective,
  type TriToggleValue,
} from './permission-tri-toggle'

export type { TriToggleDefaultEffective, TriToggleValue }

const props = withDefaults(
  defineProps<{
    modelValue: TriToggleValue
    initialValue?: TriToggleValue
    defaultEffective?: TriToggleDefaultEffective
    disabled?: boolean
    label: string
  }>(),
  {
    initialValue: undefined,
    defaultEffective: 'unknown',
    disabled: false,
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: TriToggleValue]
}>()

const { t } = useI18n()

const isUnchanged = computed(
  () => props.initialValue === undefined || props.modelValue === props.initialValue,
)

const knobPosition = computed(() =>
  resolveTriKnobPosition(props.modelValue, props.defaultEffective),
)

const trackTone = computed(() => resolveTriTrackTone(props.modelValue))

const stateLabel = computed(() =>
  t(triToggleStateLabelKey(props.modelValue, props.defaultEffective)),
)

const changeBadgeLabel = computed(() =>
  t(isUnchanged.value ? 'workspaceUpdates.unchanged' : 'workspaceUpdates.changed'),
)

function handleClick() {
  if (props.disabled) return
  emit(
    'update:modelValue',
    nextTriToggleValue(props.modelValue, {
      defaultEffective: props.defaultEffective,
      allowKeepMixed: props.initialValue === 'mixed',
    }),
  )
}

function handleKeydown(event: KeyboardEvent) {
  if (props.disabled) return
  const next = keyToTriToggleValue(event.key, {
    defaultEffective: props.defaultEffective,
    initialValue: props.initialValue,
  })
  if (next !== null) {
    event.preventDefault()
    emit('update:modelValue', next)
  }
}

function handleReset() {
  if (props.disabled || props.initialValue === undefined) return
  emit('update:modelValue', props.initialValue)
}
</script>

<template>
  <div class="tri-control" :class="{ changed: !isUnchanged }">
    <button
      type="button"
      class="permission-tri-toggle"
      :class="[
        `state-${trackTone}`,
        `pos-${knobPosition}`,
        { disabled, unchanged: isUnchanged, changed: !isUnchanged },
      ]"
      :disabled="disabled"
      :title="`${stateLabel} (${changeBadgeLabel})`"
      :aria-label="`${label}: ${stateLabel} · ${changeBadgeLabel}`"
      :data-state="modelValue"
      :data-unchanged="String(isUnchanged)"
      @click="handleClick"
      @keydown="handleKeydown"
    >
      <span class="tri-track" aria-hidden="true">
        <span class="tri-thumb" />
      </span>
      <span class="tri-caption">{{ stateLabel }}</span>
    </button>

    <span
      class="tri-status-badge"
      :class="isUnchanged ? 'is-unchanged' : 'is-changed'"
    >
      {{ changeBadgeLabel }}
    </span>

    <button
      v-if="!isUnchanged && initialValue !== undefined"
      type="button"
      class="tri-reset-btn"
      :disabled="disabled"
      :title="t('workspaceUpdates.resetUnchanged')"
      :aria-label="`${label}: ${t('workspaceUpdates.resetUnchanged')}`"
      @click="handleReset"
    >
      ↺
    </button>
  </div>
</template>

<style scoped>
.tri-control {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 6px;
}

.permission-tri-toggle {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 2px 4px;
  border: none;
  background: transparent;
  color: inherit;
  cursor: pointer;
  font: inherit;
  border-radius: 999px;
}

.permission-tri-toggle:focus-visible,
.tri-reset-btn:focus-visible {
  outline: 2px solid var(--accent, #2563eb);
  outline-offset: 2px;
}

.permission-tri-toggle.disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.tri-track {
  position: relative;
  display: inline-flex;
  align-items: center;
  width: 52px;
  height: 24px;
  padding: 2px;
  border-radius: 999px;
  border: 1.5px solid #cbd5e1;
  background: #e2e8f0;
  transition:
    background-color 0.16s ease,
    border-color 0.16s ease;
  box-sizing: border-box;
  flex-shrink: 0;
}

.tri-thumb {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: #ffffff;
  border: 1px solid rgba(15, 23, 42, 0.14);
  box-shadow: 0 1px 3px rgba(15, 23, 42, 0.22);
  transition: transform 0.16s ease;
}

.permission-tri-toggle.pos-left .tri-thumb {
  transform: translateX(0);
}

.permission-tri-toggle.pos-center .tri-thumb {
  transform: translateX(14px);
}

.permission-tri-toggle.pos-right .tri-thumb {
  transform: translateX(28px);
}

.permission-tri-toggle.state-deny .tri-track {
  background: #ef4444;
  border-color: #dc2626;
}

.permission-tri-toggle.state-allow .tri-track {
  background: #22c55e;
  border-color: #16a34a;
}

.permission-tri-toggle.state-mixed .tri-track {
  background: #3b82f6;
  border-color: #2563eb;
}

.tri-caption {
  min-width: 72px;
  text-align: left;
  font-size: 12px;
  color: var(--muted, #64748b);
  white-space: nowrap;
}

.permission-tri-toggle.state-deny .tri-caption {
  color: #b91c1c;
  font-weight: 500;
}

.permission-tri-toggle.state-allow .tri-caption {
  color: #15803d;
  font-weight: 500;
}

.permission-tri-toggle.state-mixed .tri-caption {
  color: #1d4ed8;
  font-weight: 500;
}

.tri-status-badge {
  display: inline-flex;
  align-items: center;
  height: 20px;
  padding: 0 7px;
  border-radius: 999px;
  font-size: 11px;
  line-height: 1;
  white-space: nowrap;
  border: 1px solid transparent;
}

.tri-status-badge.is-unchanged {
  color: var(--muted, #64748b);
  background: color-mix(in srgb, currentColor 7%, transparent);
  border-color: color-mix(in srgb, currentColor 18%, transparent);
}

.tri-status-badge.is-changed {
  color: #1d4ed8;
  background: rgba(59, 130, 246, 0.14);
  border-color: rgba(59, 130, 246, 0.36);
  font-weight: 600;
}

.tri-reset-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  padding: 0;
  border-radius: 999px;
  border: 1px solid color-mix(in srgb, currentColor 22%, transparent);
  background: transparent;
  color: var(--muted, #475569);
  font-size: 12px;
  line-height: 1;
  cursor: pointer;
}

.tri-reset-btn:hover:not(:disabled) {
  color: inherit;
  border-color: color-mix(in srgb, currentColor 40%, transparent);
  background: color-mix(in srgb, currentColor 8%, transparent);
}

.tri-reset-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

:root[data-theme='dark'] .tri-track {
  border-color: rgba(148, 163, 184, 0.35);
  background: rgba(148, 163, 184, 0.2);
}

:root[data-theme='dark'] .tri-thumb {
  background: #f8fafc;
  border-color: rgba(15, 23, 42, 0.35);
}

:root[data-theme='dark'] .permission-tri-toggle.state-deny .tri-track {
  background: #dc2626;
  border-color: #f87171;
}

:root[data-theme='dark'] .permission-tri-toggle.state-allow .tri-track {
  background: #16a34a;
  border-color: #4ade80;
}

:root[data-theme='dark'] .permission-tri-toggle.state-mixed .tri-track {
  background: #2563eb;
  border-color: #60a5fa;
}

:root[data-theme='dark'] .permission-tri-toggle.state-deny .tri-caption {
  color: #fca5a5;
}

:root[data-theme='dark'] .permission-tri-toggle.state-allow .tri-caption {
  color: #86efac;
}

:root[data-theme='dark'] .permission-tri-toggle.state-mixed .tri-caption {
  color: #93c5fd;
}

:root[data-theme='dark'] .tri-status-badge.is-changed {
  color: #93c5fd;
  background: rgba(59, 130, 246, 0.2);
  border-color: rgba(96, 165, 250, 0.45);
}

@media (prefers-color-scheme: dark) {
  :root:not([data-theme='light']) .tri-track {
    border-color: rgba(148, 163, 184, 0.35);
    background: rgba(148, 163, 184, 0.2);
  }

  :root:not([data-theme='light']) .tri-thumb {
    background: #f8fafc;
    border-color: rgba(15, 23, 42, 0.35);
  }

  :root:not([data-theme='light']) .permission-tri-toggle.state-deny .tri-track {
    background: #dc2626;
    border-color: #f87171;
  }

  :root:not([data-theme='light']) .permission-tri-toggle.state-allow .tri-track {
    background: #16a34a;
    border-color: #4ade80;
  }

  :root:not([data-theme='light']) .permission-tri-toggle.state-mixed .tri-track {
    background: #2563eb;
    border-color: #60a5fa;
  }

  :root:not([data-theme='light']) .permission-tri-toggle.state-deny .tri-caption {
    color: #fca5a5;
  }

  :root:not([data-theme='light']) .permission-tri-toggle.state-allow .tri-caption {
    color: #86efac;
  }

  :root:not([data-theme='light']) .permission-tri-toggle.state-mixed .tri-caption {
    color: #93c5fd;
  }

  :root:not([data-theme='light']) .tri-status-badge.is-changed {
    color: #93c5fd;
    background: rgba(59, 130, 246, 0.2);
    border-color: rgba(96, 165, 250, 0.45);
  }
}
</style>
