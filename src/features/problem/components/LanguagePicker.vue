<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { ProblemDetail } from '../types'
import {
  languageGroups,
  languageDisplayName,
  languageRefOf,
  pinnedLanguages,
  LEGACY_LANGUAGE_REFS,
} from '../problem-languages'

/**
 * 语言两级选择器（语言 → 版本），提交页与在线 IDE 共用。
 * 题目钉死了 languages 列表时：第一级为去重语言，第二级为该语言的
 * 版本，`options` 以只读徽标展示（服务端钉死，不可编辑）；未钉死时
 * 回退旧语义单选（python3/go/cpp17）。v-model 是语言引用
 * （'cpp/17' 或旧语义 'cpp17'）。
 *
 * 变更只上报（change 事件）、不直接写 v-model：父组件可能弹
 * "替换代码？"确认。取消时父组件调用 reset() 把本地显示拨回 v-model。
 */
const props = defineProps<{
  problem: Pick<ProblemDetail, 'languages'> | null
  disabled?: boolean
}>()
const modelValue = defineModel<string>({ required: true })
const emit = defineEmits<{ change: [ref: string] }>()

const localRef = ref(modelValue.value)
watch(modelValue, (value) => {
  localRef.value = value
})

function reset() {
  localRef.value = modelValue.value
}
defineExpose({ reset })

const pinned = computed(() => pinnedLanguages(props.problem))
const groups = computed(() =>
  pinned.value ? languageGroups(pinned.value) : [],
)
const legacyOptions = computed(() =>
  LEGACY_LANGUAGE_REFS.map((ref) => ({
    ref,
    label: ref === 'cpp17' ? 'C++ 17' : ref === 'python3' ? 'Python 3' : 'Go',
  })),
)

const isPinned = computed(() => pinned.value !== null)
const currentGroup = computed(
  () =>
    groups.value.find((group) =>
      group.versions.some((item) => languageRefOf(item.entry) === localRef.value),
    ) ??
    groups.value.find((group) => group.language === localRef.value.split('/')[0]),
)
const currentEntry = computed(() =>
  pinned.value?.find((entry) => languageRefOf(entry) === localRef.value),
)

function firstRefOfLanguage(language: string): string {
  const group = groups.value.find((item) => item.language === language)
  return group ? languageRefOf(group.versions[0].entry) : localRef.value
}

function onLanguageChange(event: Event) {
  localRef.value = firstRefOfLanguage((event.target as HTMLSelectElement).value)
  emit('change', localRef.value)
}

function onVersionChange(event: Event) {
  localRef.value = (event.target as HTMLSelectElement).value
  emit('change', localRef.value)
}

function onLegacyChange(event: Event) {
  localRef.value = (event.target as HTMLSelectElement).value
  emit('change', localRef.value)
}
</script>

<template>
  <div class="language-picker">
    <template v-if="isPinned">
      <label>
        {{ $t('problemSubmit.language') }}
        <select
          :value="currentGroup?.language ?? ''"
          :disabled="disabled"
          @change="onLanguageChange"
        >
          <option
            v-for="group in groups"
            :key="group.language"
            :value="group.language"
          >
            {{ languageDisplayName(group.language) }}
          </option>
        </select>
      </label>
      <label>
        {{ $t('problemSubmit.version') }}
        <select
          :value="localRef"
          :disabled="disabled"
          @change="onVersionChange"
        >
          <option
            v-for="item in currentGroup?.versions ?? []"
            :key="item.version"
            :value="languageRefOf(item.entry)"
          >
            {{ item.version }}
          </option>
        </select>
      </label>
      <span
        v-if="currentEntry?.options"
        class="options-badge"
        :title="$t('problemSubmit.pinnedOptions')"
      >
        {{ currentEntry.options }}
      </span>
    </template>
    <template v-else>
      <label>
        {{ $t('problemSubmit.language') }}
        <select
          :value="localRef"
          :disabled="disabled"
          @change="onLegacyChange"
        >
          <option
            v-for="option in legacyOptions"
            :key="option.ref"
            :value="option.ref"
          >
            {{ option.label }}
          </option>
        </select>
      </label>
    </template>
  </div>
</template>

<style scoped>
.language-picker {
  display: flex;
  align-items: end;
  gap: 12px;
  flex-wrap: wrap;
}
.language-picker label {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 140px;
}
.options-badge {
  padding: 4px 10px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: var(--surface-muted);
  color: var(--muted);
  font-family: monospace;
  font-size: 0.78rem;
  white-space: nowrap;
}
</style>
