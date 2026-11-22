<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { NButton, NDatePicker } from 'naive-ui'
import UserPicker, { type PickedUser } from '../../user/UserPicker.vue'
import type { LogFilters } from '../types'
import { logDateRange } from '../log-filters'

const props = defineProps<{ modelValue: LogFilters }>()
const emit = defineEmits<{ 'update:modelValue': [value: LogFilters] }>()
const from = ref<string | null>(null)
const to = ref<string | null>(null)
const actors = ref<PickedUser[]>([])
const range = computed(() => logDateRange(from.value ?? '', to.value ?? ''))

watch([from, to, actors], () => {
  if (!range.value) return
  const actorIds = actors.value.map((actor) => actor.id).join(',') || undefined
  if (
    props.modelValue.from === range.value.from &&
    props.modelValue.to === range.value.to &&
    props.modelValue.actorIds === actorIds
  )
    return
  emit('update:modelValue', { ...props.modelValue, ...range.value, actorIds })
})

function reset() {
  from.value = null
  to.value = null
  actors.value = []
  emit('update:modelValue', {})
}
</script>

<template>
  <div class="log-filters">
    <div class="filter-row">
      <div class="date-filter">
        <span>{{ $t('adminLogs.dateRange') }}</span>
        <NDatePicker
          v-model:formatted-value="from"
          class="date-select"
          type="date"
          value-format="yyyy-MM-dd"
          format="yyyy-MM-dd"
          :placeholder="$t('adminLogs.from')"
          size="small"
          clearable
        />
        <span aria-hidden="true">–</span>
        <NDatePicker
          v-model:formatted-value="to"
          class="date-select"
          type="date"
          value-format="yyyy-MM-dd"
          format="yyyy-MM-dd"
          :placeholder="$t('adminLogs.to')"
          size="small"
          clearable
        />
      </div>
      <div class="actor-filter">
        <span>{{ $t('adminLogs.actors') }}</span>
        <UserPicker
          v-model="actors"
          class="actor-select"
          source="admin"
          :placeholder="$t('adminLogs.actors')"
          :page-size="50"
        />
      </div>
      <NButton size="small" secondary @click="reset">
        {{ $t('adminLogs.reset') }}
      </NButton>
    </div>
    <p v-if="!range" class="filter-error" role="alert">
      {{ $t('adminLogs.invalidRange') }}
    </p>
  </div>
</template>

<style scoped>
.log-filters {
  padding: 12px 0;
  font-size: 0.8rem;
}
.filter-row,
.date-filter,
.actor-filter {
  display: flex;
  align-items: center;
  gap: 8px;
}
.filter-row {
  flex-wrap: wrap;
}
.date-select {
  width: 138px;
}
.actor-select {
  width: 250px;
}
.filter-error {
  color: var(--danger);
}
@media (max-width: 720px) {
  .date-filter,
  .actor-filter,
  .actor-select {
    width: 100%;
  }
  .date-filter {
    display: grid;
    grid-template-columns: auto 1fr auto 1fr;
  }
  .date-select {
    width: 100%;
  }
}
</style>
