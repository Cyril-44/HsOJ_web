<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { NTreeSelect, type TreeSelectOption } from 'naive-ui'
import { useI18n } from 'vue-i18n'
import UserPicker, { type PickedUser } from '../../user/UserPicker.vue'
import type { LogFilters, LogActionOption } from '../types'
import { logDateRange } from '../log-filters'

const props = defineProps<{
  modelValue: LogFilters
  sources: string[]
  actions: LogActionOption[]
}>()
const emit = defineEmits<{ 'update:modelValue': [value: LogFilters] }>()
const { t } = useI18n()
const from = ref('')
const to = ref('')
const actors = ref<PickedUser[]>([])
const choosingActors = ref(false)
const range = computed(() => logDateRange(from.value, to.value))
const selectedSources = computed(
  () => props.modelValue.sources?.split(',') ?? [],
)
const selectedActions = computed(
  () => props.modelValue.actions?.split(',') ?? [],
)
const sourceKey = (source: string) => `source:${source}`
const actionKey = (source: string, action: string) =>
  `action:${source}:${action}`
const selectedLogTypes = computed(() => [
  ...selectedSources.value.map(sourceKey),
  ...selectedActions.value.map((action) => `action:${action}`),
])
const logTypeOptions = computed<TreeSelectOption[]>(() =>
  props.sources.map((source) => {
    const actions = props.actions.filter((item) => item.source === source)
    return {
      key: sourceKey(source),
      label: t(`adminLogs.source.${source}`),
      children: actions.length
        ? actions.map((item) => ({
            key: actionKey(source, item.action),
            label: item.action,
          }))
        : undefined,
    }
  }),
)
function update(sources: string[], actions: string[]) {
  emit('update:modelValue', {
    ...props.modelValue,
    sources: sources.length ? sources.join(',') : undefined,
    actions: actions.length ? actions.join(',') : undefined,
  })
}
function updateLogTypes(
  value: string | number | Array<string | number> | null,
) {
  const values = Array.isArray(value)
    ? value.map(String)
    : value == null
      ? []
      : [String(value)]
  const sources = new Set(
    values
      .filter((item) => item.startsWith('source:'))
      .map((item) => item.slice('source:'.length)),
  )
  const actions = new Set(
    values
      .filter((item) => item.startsWith('action:'))
      .map((item) => item.slice('action:'.length))
      .filter((item) => !sources.has(item.split(':', 1)[0])),
  )
  for (const source of props.sources) {
    if (sources.has(source)) continue
    const children = props.actions.filter((item) => item.source === source)
    if (
      children.length &&
      children.every((item) => actions.has(`${source}:${item.action}`))
    ) {
      sources.add(source)
      for (const item of children) actions.delete(`${source}:${item.action}`)
    }
  }
  update([...sources], [...actions])
}
watch(
  [from, to, actors],
  () => {
    if (!range.value) return
    emit('update:modelValue', {
      ...props.modelValue,
      ...range.value,
      actorIds: actors.value.length
        ? actors.value.map((u) => u.id).join(',')
        : undefined,
    })
  },
  { deep: true },
)
function reset() {
  from.value = ''
  to.value = ''
  actors.value = []
  emit('update:modelValue', {})
}
</script>

<template>
  <div class="log-filters">
    <div class="filter-row">
      <div class="log-type-filter">
        <span>{{ $t('adminLogs.sources') }}</span>
        <NTreeSelect
          class="log-type-select"
          :value="selectedLogTypes"
          :options="logTypeOptions"
          :placeholder="$t('adminLogs.sourcesHint')"
          multiple
          cascade
          checkable
          clearable
          filterable
          show-line
          show-path
          default-expand-all
          check-strategy="all"
          max-tag-count="responsive"
          size="small"
          @update:value="updateLogTypes"
        />
      </div>
      <label>{{ $t('adminLogs.from') }}<input
        v-model="from"
        type="date"
      ></label>
      <label>{{ $t('adminLogs.to') }}<input
        v-model="to"
        type="date"
      ></label>
      <button
        type="button"
        class="secondary small-button"
        :aria-expanded="choosingActors"
        @click="choosingActors = !choosingActors"
      >
        {{ $t('adminLogs.actors')
        }}<span v-if="actors.length"> ({{ actors.length }})</span>
      </button>
      <button
        type="button"
        class="secondary small-button"
        @click="reset"
      >
        {{ $t('adminLogs.reset') }}
      </button>
    </div>
    <p
      v-if="!range"
      class="filter-error"
      role="alert"
    >
      {{ $t('adminLogs.invalidRange') }}
    </p>
    <UserPicker
      v-if="choosingActors"
      v-model="actors"
      source="admin"
    />
  </div>
</template>

<style scoped>
.log-filters {
  padding: 12px 0;
  font-size: 0.8rem;
}
.filter-row,
.filter-row label {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
.log-type-filter {
  display: flex;
  align-items: center;
  gap: 8px;
}
.log-type-select {
  width: min(360px, 42vw);
  min-width: 240px;
}
.log-type-select :deep(.n-base-selection) {
  --n-border-radius: 8px !important;
}
.filter-row input {
  width: 145px;
  min-height: 30px;
  padding: 4px 7px;
}
.filter-error {
  color: var(--danger);
}
@media (max-width: 720px) {
  .log-type-filter,
  .log-type-select {
    width: 100%;
  }
  .log-type-select {
    min-width: 0;
  }
}
</style>
