<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { NDropdown } from 'naive-ui'
import type { ProblemDetail } from '../types'
import {
  languageGroups,
  languageDisplayName,
  languageRefOf,
} from '../problem-languages'

const props = defineProps<{
  problem: Pick<ProblemDetail, 'languages'> | null
  disabled?: boolean
}>()
const model = defineModel<string>({ required: true })
const emit = defineEmits<{ change: [ref: string] }>()
const localRef = ref(model.value)
const show = ref(false)
watch(model, (value) => {
  localRef.value = value
})
const entries = computed(() => props.problem?.languages ?? [])
const current = computed(() =>
  entries.value.find((entry) => languageRefOf(entry) === localRef.value),
)
const display = computed(() =>
  current.value
    ? `${languageDisplayName(current.value.language)} ${current.value.version || ''}`.trim()
    : '',
)
const options = computed(() =>
  languageGroups(entries.value).map((group) => {
    const label = languageDisplayName(group.language)
    if (group.versions.length === 1 && !group.versions[0].version)
      return { key: languageRefOf(group.versions[0].entry), label }
    return {
      key: `language:${group.language}`,
      label,
      children: group.versions.map((item) => ({ key: languageRefOf(item.entry), label: item.version || label })),
    }
  }),
)
function select(key: string | number) {
  const next = String(key)
  if (!entries.value.some((entry) => languageRefOf(entry) === next)) return
  localRef.value = next
  emit('change', next)
}
function reset() {
  localRef.value = model.value
}
defineExpose({ reset })
</script>

<template>
  <div class="language-picker">
    <NDropdown
      v-model:show="show"
      trigger="click"
      placement="bottom-start"
      :options="options"
      :value="localRef"
      :disabled="disabled || !options.length"
      @select="select"
    >
      <button
        type="button"
        class="language-trigger"
        :disabled="disabled || !options.length"
        :aria-label="$t('problemSubmit.language')"
        aria-haspopup="menu"
        :aria-expanded="show"
        :title="
          current?.options
            ? `${$t('problemSubmit.pinnedOptions')}: ${current.options}`
            : display
        "
      >
        <span>{{ display || $t('problemSubmit.language') }}</span><svg
          viewBox="0 0 16 16"
          aria-hidden="true"
        >
          <path d="m4 6 4 4 4-4" />
        </svg>
      </button>
    </NDropdown>
  </div>
</template>

<style scoped>
.language-picker {
  min-width: 0;
}
.language-trigger {
  display: inline-flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  min-width: 120px;
  max-width: 100%;
  height: 32px;
  padding: 5px 10px;
  border: 1px solid var(--border);
  border-radius: 4px;
  background: var(--surface-raised);
  color: var(--text);
  cursor: pointer;
  font: inherit;
  font-size: 13px;
  white-space: nowrap;
}
.language-trigger:hover:not(:disabled),
.language-trigger[aria-expanded='true'] {
  border-color: var(--primary);
}
.language-trigger:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: 2px;
}
.language-trigger:disabled {
  opacity: 0.5;
  cursor: default;
}
.language-trigger svg {
  flex: none;
  width: 14px;
  height: 14px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.5;
}
</style>
