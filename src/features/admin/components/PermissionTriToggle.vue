<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  nextTriToggleValue,
  resolveTriKnobPosition,
  triToggleStateLabelKey,
  type TriToggleDefaultEffective,
  type TriToggleValue,
} from './permission-tri-toggle'

export type { TriToggleDefaultEffective, TriToggleValue }

const props = withDefaults(
  defineProps<{
    modelValue: TriToggleValue
    defaultEffective?: TriToggleDefaultEffective
    disabled?: boolean
    label: string
  }>(),
  {
    defaultEffective: 'unknown',
    disabled: false,
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: TriToggleValue]
}>()

const { t } = useI18n()

const knobPosition = computed(() =>
  resolveTriKnobPosition(props.modelValue, props.defaultEffective),
)

const stateLabel = computed(() =>
  t(triToggleStateLabelKey(props.modelValue, props.defaultEffective)),
)

function handleClick() {
  if (props.disabled) return
  emit('update:modelValue', nextTriToggleValue(props.modelValue))
}

function handleKeydown(event: KeyboardEvent) {
  if (props.disabled) return
  if (event.key === 'ArrowLeft') {
    event.preventDefault()
    emit('update:modelValue', 'deny')
  } else if (event.key === 'ArrowRight') {
    event.preventDefault()
    emit('update:modelValue', 'allow')
  } else if (event.key === 'Backspace' || event.key === '0') {
    event.preventDefault()
    emit('update:modelValue', 'default')
  }
}
</script>

<template>
  <button
    type="button"
    class="permission-tri-toggle"
    :class="[`state-${modelValue}`, `pos-${knobPosition}`, { disabled }]"
    :disabled="disabled"
    :title="stateLabel"
    :aria-label="`${label}: ${stateLabel}`"
    :data-state="modelValue"
    @click="handleClick"
    @keydown="handleKeydown"
  >
    <span class="tri-track" aria-hidden="true">
      <span class="tri-thumb" />
    </span>
    <span class="tri-caption">{{ stateLabel }}</span>
  </button>
</template>

<style scoped>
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

.permission-tri-toggle:focus-visible {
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
  min-width: 78px;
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
}
</style>
