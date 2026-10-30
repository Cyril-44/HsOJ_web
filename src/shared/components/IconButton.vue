<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

const props = withDefaults(
  defineProps<{
    icon?: 'close' | 'previous' | 'next' | 'first' | 'last'
    label?: string
    disabled?: boolean
  }>(),
  { icon: 'close', label: '', disabled: false },
)
const { t } = useI18n()
const labels = {
  close: 'common.close',
  previous: 'pagination.prev',
  next: 'pagination.next',
  first: 'pagination.first',
  last: 'pagination.last',
}
const paths = {
  close: 'm6 6 12 12M6 18 18 6',
  previous: 'm15 6-6 6 6 6',
  next: 'm9 6 6 6-6 6',
  first: 'm15 6-6 6 6 6M5 6v12',
  last: 'm9 6 6 6-6 6M19 6v12',
}
const accessibleLabel = computed(() => props.label || t(labels[props.icon]))
</script>

<template>
  <button
    class="icon-control"
    type="button"
    :disabled="disabled"
    :aria-label="accessibleLabel"
    :title="accessibleLabel"
  >
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.8"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path :d="paths[icon]" />
    </svg>
  </button>
</template>

<style scoped>
.icon-control {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 32px;
  min-width: 32px;
  height: 32px;
  min-height: 32px;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 8px;
  background: transparent;
  color: var(--muted);
  box-shadow: none;
  cursor: pointer;
  transition:
    color 0.15s,
    background-color 0.15s,
    border-color 0.15s;
}
.icon-control svg {
  display: block;
  width: 18px;
  height: 18px;
  pointer-events: none;
}
.icon-control:hover:not(:disabled) {
  color: var(--primary);
  background: color-mix(in srgb, var(--primary) 11%, transparent);
  border-color: color-mix(in srgb, var(--primary) 18%, transparent);
}
.icon-control:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: 2px;
}
.icon-control:disabled {
  opacity: 0.35;
  cursor: default;
}
@media (prefers-reduced-motion: reduce) {
  .icon-control {
    transition: none;
  }
}
</style>
