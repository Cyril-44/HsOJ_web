<script setup lang="ts">
import { computed } from 'vue'
export type SortRule = {
  field: 'totalTimeMs' | 'maxTimeMs' | 'peakMemoryKb'
  direction: 'asc' | 'desc'
}
const props = defineProps<{ modelValue: SortRule[] }>()
const emit = defineEmits<{ 'update:modelValue': [value: SortRule[]] }>()
const fields = [
  { value: 'maxTimeMs', label: 'submission.maxTime' },
  { value: 'totalTimeMs', label: 'submission.totalTime' },
  { value: 'peakMemoryKb', label: 'submission.peakMemory' },
] as const
const available = computed(() =>
  fields.filter(
    (item) => !props.modelValue.some((rule) => rule.field === item.value),
  ),
)
function update(index: number, change: Partial<SortRule>) {
  emit(
    'update:modelValue',
    props.modelValue.map((item, i) =>
      i === index ? { ...item, ...change } : item,
    ),
  )
}
function add() {
  const field = available.value[0]?.value
  if (field)
    emit('update:modelValue', [
      ...props.modelValue,
      { field, direction: 'asc' },
    ])
}
</script>
<template>
  <div
    class="submission-sort-controls"
    :aria-label="$t('submission.sort.title')"
  >
    <span>{{ $t('submission.sort.title') }}</span>
    <span
      v-if="!modelValue.length"
      class="muted"
    >{{
      $t('submission.sort.newest')
    }}</span>
    <div
      v-for="(rule, index) in modelValue"
      :key="index"
      class="sort-rule"
    >
      <span class="sort-priority">{{ index + 1 }}</span>
      <select
        :value="rule.field"
        :aria-label="$t('submission.sort.field')"
        @change="
          update(index, {
            field: ($event.target as HTMLSelectElement)
              .value as SortRule['field'],
          })
        "
      >
        <option
          v-for="field in fields"
          :key="field.value"
          :value="field.value"
          :disabled="
            modelValue.some(
              (item, i) => i !== index && item.field === field.value,
            )
          "
        >
          {{ $t(field.label) }}
        </option>
      </select>
      <select
        :value="rule.direction"
        :aria-label="$t('submission.sort.direction')"
        @change="
          update(index, {
            direction: ($event.target as HTMLSelectElement)
              .value as SortRule['direction'],
          })
        "
      >
        <option value="asc">
          {{ $t('submission.sort.asc') }}
        </option>
        <option value="desc">
          {{ $t('submission.sort.desc') }}
        </option>
      </select>
      <button
        type="button"
        class="secondary"
        :aria-label="$t('submission.sort.remove')"
        @click="
          emit(
            'update:modelValue',
            modelValue.filter((_, i) => i !== index),
          )
        "
      >
        ×
      </button>
    </div>
    <button
      v-if="available.length"
      type="button"
      class="secondary"
      @click="add"
    >
      {{ $t('submission.sort.add') }}
    </button>
    <button
      v-if="modelValue.length"
      type="button"
      class="secondary"
      @click="emit('update:modelValue', [])"
    >
      {{ $t('submission.sort.reset') }}
    </button>
  </div>
</template>
<style scoped>
.submission-sort-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  padding: 12px 0;
}
.sort-rule {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
}
.sort-rule select {
  width: auto;
  max-width: 150px;
}
.sort-rule button {
  padding: 6px 9px;
}
.sort-priority {
  color: var(--primary);
  font-variant-numeric: tabular-nums;
}
</style>
