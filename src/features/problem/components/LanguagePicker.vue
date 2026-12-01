<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { NPopover } from 'naive-ui'
import type { ProblemDetail, ProblemLanguage } from '../types'
import {
  languageDisplayName,
  languageGroups,
  languageRefOf,
} from '../problem-languages'

const props = withDefaults(
  defineProps<{
    problem: Pick<ProblemDetail, 'languages'> | null
    disabled?: boolean
    expanded?: boolean
  }>(),
  {
    disabled: false,
    expanded: false,
  },
)
const model = defineModel<string>({ required: true })
const emit = defineEmits<{ change: [ref: string] }>()
const localRef = ref(model.value)
const show = ref(false)
watch(model, (value) => {
  localRef.value = value
})
const entries = computed(() => props.problem?.languages ?? [])
const groups = computed(() => languageGroups(entries.value))
const current = computed(() =>
  entries.value.find((entry) => languageRefOf(entry) === localRef.value),
)
function optionLabel(entry: Pick<ProblemLanguage, 'language' | 'version'>): string {
  if (entry.language === 'pascal' && entry.version === 'fpc') return 'Pascal'
  return `${languageDisplayName(entry.language)} ${entry.version || ''}`.trim()
}
const display = computed(() =>
  current.value ? optionLabel(current.value) : '',
)
function optionTitle(entry: ProblemLanguage): string {
  return entry.options ? `${optionLabel(entry)} (${entry.options})` : optionLabel(entry)
}
function select(key: string) {
  if (!entries.value.some((entry) => languageRefOf(entry) === key)) return
  localRef.value = key
  show.value = false
  emit('change', key)
}
function reset() {
  localRef.value = model.value
}
defineExpose({ reset })
</script>

<template>
  <div
    class="language-picker"
    :class="{ 'language-picker--expanded': expanded && entries.length > 0 }"
  >
    <div
      v-if="expanded && entries.length > 0"
      class="language-options-inline"
      role="radiogroup"
      :aria-label="$t('problemSubmit.language')"
    >
      <div
        v-for="group in groups"
        :key="group.language"
        class="language-inline-group"
        :class="{ 'language-inline-group--family': group.versions.length > 1 }"
      >
        <button
          v-for="item in group.versions"
          :key="languageRefOf(item.entry)"
          type="button"
          role="radio"
          class="language-option"
          :class="{ 'is-selected': localRef === languageRefOf(item.entry) }"
          :aria-checked="localRef === languageRefOf(item.entry)"
          :data-language-ref="languageRefOf(item.entry)"
          :disabled="disabled"
          :title="
            item.entry.options
              ? `${$t('problemSubmit.pinnedOptions')}: ${item.entry.options}`
              : optionTitle(item.entry)
          "
          @click="select(languageRefOf(item.entry))"
        >
          {{ optionLabel(item.entry) }}
        </button>
      </div>
    </div>

    <NPopover
      v-else
      v-model:show="show"
      trigger="click"
      placement="bottom-start"
      :disabled="disabled || !entries.length"
      :show-arrow="false"
    >
      <template #trigger>
        <button
          type="button"
          class="language-trigger"
          :disabled="disabled || !entries.length"
          :aria-label="$t('problemSubmit.language')"
          aria-haspopup="listbox"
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
      </template>
      <div
        class="language-popover"
        role="listbox"
        :aria-label="$t('problemSubmit.language')"
      >
        <div
          v-for="group in groups"
          :key="group.language"
          class="language-popover-group"
        >
          <span
            v-if="group.versions.length > 1"
            class="language-popover-family"
          >{{ languageDisplayName(group.language) }}</span>
          <div class="language-popover-options">
            <button
              v-for="item in group.versions"
              :key="languageRefOf(item.entry)"
              type="button"
              role="option"
              class="language-option"
              :class="{ 'is-selected': localRef === languageRefOf(item.entry) }"
              :aria-selected="localRef === languageRefOf(item.entry)"
              :data-language-ref="languageRefOf(item.entry)"
              :disabled="disabled"
              :title="
                item.entry.options
                  ? `${$t('problemSubmit.pinnedOptions')}: ${item.entry.options}`
                  : optionTitle(item.entry)
              "
              @click="select(languageRefOf(item.entry))"
            >
              {{ optionLabel(item.entry) }}
            </button>
          </div>
        </div>
      </div>
    </NPopover>
  </div>
</template>

<style scoped>
.language-picker {
  min-width: 0;
}
.language-picker--expanded {
  flex: 1 1 auto;
}
.language-options-inline {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.language-inline-group {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.language-inline-group--family {
  padding: 2px;
  border-radius: 6px;
  background: var(--surface-muted);
}
.language-option {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 28px;
  padding: 4px 10px;
  border: 1px solid var(--border);
  border-radius: 4px;
  background: var(--surface-raised);
  color: var(--text);
  cursor: pointer;
  font: inherit;
  font-size: 13px;
  line-height: 1;
  white-space: nowrap;
  transition: border-color 0.12s ease, background-color 0.12s ease, color 0.12s ease;
}
.language-option:hover:not(:disabled) {
  border-color: var(--primary);
}
.language-option.is-selected {
  border-color: var(--primary);
  background: var(--primary-soft);
  color: var(--primary);
  font-weight: 600;
}
.language-option:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: 2px;
}
.language-option:disabled {
  opacity: 0.5;
  cursor: default;
}
.language-popover {
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-width: min(440px, 82vw);
  padding: 4px 2px;
}
.language-popover-group {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.language-popover-family {
  color: var(--muted);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.02em;
}
.language-popover-options {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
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
