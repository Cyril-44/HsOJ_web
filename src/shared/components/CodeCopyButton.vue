<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { copyText } from '../clipboard/clipboard'
import { notify } from '../notifications/notifications'

const props = defineProps<{ source: string }>()
const { t } = useI18n()
const copying = ref(false)
const copied = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined
let generation = 0

function reset() {
  generation++
  clearTimeout(timer)
  copied.value = false
}
watch(() => props.source, reset)
onBeforeUnmount(reset)

async function copy() {
  if (copying.value) return
  copying.value = true
  const current = generation
  try {
    const success = await copyText(props.source)
    if (current !== generation) return
    if (success) {
      copied.value = true
      clearTimeout(timer)
      timer = setTimeout(reset, 1800)
    } else notify(t('sourceCopy.failed'), 'error')
  } finally {
    copying.value = false
  }
}
</script>

<template>
  <button
    class="code-copy-button"
    type="button"
    :disabled="copying"
    :aria-label="$t('sourceCopy.copy')"
    @click="copy"
  >
    <svg
      viewBox="0 0 20 20"
      aria-hidden="true"
    >
      <path
        v-if="copied"
        d="m4 10 4 4 8-8"
      />
      <g v-else>
        <rect
          x="7"
          y="7"
          width="9"
          height="10"
          rx="1.5"
        />
        <path d="M12 7V4a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h3" />
      </g>
    </svg>
    <span aria-live="polite">{{ copied ? $t('sourceCopy.copiedShort') : $t('sourceCopy.copy') }}</span>
  </button>
</template>

<style scoped>
.code-copy-button {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 26px;
  padding: 3px 8px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--muted);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.code-copy-button:hover {
  background: var(--primary-soft);
  color: var(--primary);
}
.code-copy-button:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: -2px;
}
.code-copy-button svg {
  width: 15px;
  height: 15px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.5;
}
</style>
