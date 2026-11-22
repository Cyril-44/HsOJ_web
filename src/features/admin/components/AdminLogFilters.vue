<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  NButton,
  NDatePicker,
  NSelect,
  type SelectGroupOption,
} from 'naive-ui'
import UserPicker, { type PickedUser } from '../../user/UserPicker.vue'
import type { LogFilters } from '../types'
import {
  COMMON_HTTP_STATUS_CODES,
  HTTP_STATUS_CLASSES,
  logDateRange,
  parseStatusCodesFilter,
} from '../log-filters'

const props = defineProps<{ modelValue: LogFilters }>()
const emit = defineEmits<{ 'update:modelValue': [value: LogFilters] }>()
const { t } = useI18n()
const from = ref<string | null>(null)
const to = ref<string | null>(null)
const actors = ref<PickedUser[]>([])
const statusCodes = ref<string[]>([])
const range = computed(() => logDateRange(from.value ?? '', to.value ?? ''))
const parsedStatusCodes = computed(() =>
  parseStatusCodesFilter(statusCodes.value),
)
const statusCodeOptions = computed<SelectGroupOption[]>(() => [
  {
    type: 'group',
    label: t('adminLogs.statusClassGroup'),
    key: 'classes',
    children: HTTP_STATUS_CLASSES.map((code) => ({
      label: t(`adminLogs.statusClasses.${code}`),
      value: code,
    })),
  },
  {
    type: 'group',
    label: t('adminLogs.statusCodeGroup'),
    key: 'codes',
    children: COMMON_HTTP_STATUS_CODES.map((code) => ({
      label: code,
      value: code,
    })),
  },
])

watch([from, to, actors, statusCodes], () => {
  if (!range.value || !parsedStatusCodes.value) return
  const actorIds = actors.value.map((actor) => actor.id).join(',') || undefined
  const statusQuery = parsedStatusCodes.value.join(',') || undefined
  if (
    props.modelValue.from === range.value.from &&
    props.modelValue.to === range.value.to &&
    props.modelValue.actorIds === actorIds &&
    props.modelValue.statusCodes === statusQuery
  )
    return
  const next: LogFilters = { ...props.modelValue, ...range.value, actorIds }
  if (statusQuery) next.statusCodes = statusQuery
  else delete next.statusCodes
  emit('update:modelValue', next)
})

function reset() {
  from.value = null
  to.value = null
  actors.value = []
  statusCodes.value = []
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
      <div class="status-filter">
        <span>{{ $t('adminLogs.statusCodes') }}</span>
        <NSelect
          v-model:value="statusCodes"
          class="status-select"
          :options="statusCodeOptions"
          :status="!parsedStatusCodes ? 'error' : undefined"
          :placeholder="$t('adminLogs.statusCodesPlaceholder')"
          :aria-label="$t('adminLogs.statusCodes')"
          multiple
          filterable
          tag
          clearable
          size="small"
          max-tag-count="responsive"
        />
      </div>
      <NButton size="small" secondary @click="reset">
        {{ $t('adminLogs.reset') }}
      </NButton>
    </div>
    <p v-if="!range" class="filter-error" role="alert">
      {{ $t('adminLogs.invalidRange') }}
    </p>
    <p v-if="!parsedStatusCodes" class="filter-error" role="alert">
      {{ $t('adminLogs.invalidStatusCode') }}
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
.actor-filter,
.status-filter {
  display: flex;
  align-items: center;
  gap: 8px;
}
.filter-row {
  flex-wrap: wrap;
}
.date-filter > span,
.actor-filter > span,
.status-filter > span {
  white-space: nowrap;
  flex-shrink: 0;
}
.date-select {
  width: 138px;
}
.actor-select {
  width: 250px;
}
.status-select {
  width: 220px;
}
.filter-error {
  color: var(--danger);
}
@media (max-width: 720px) {
  .date-filter,
  .actor-filter,
  .status-filter {
    width: 100%;
  }
  .actor-select,
  .status-select {
    flex: 1;
    min-width: 0;
    width: auto;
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
