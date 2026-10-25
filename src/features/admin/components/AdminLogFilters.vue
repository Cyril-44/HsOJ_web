<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import UserPicker, { type PickedUser } from '../../user/UserPicker.vue'
import type { LogFilters, LogActionOption } from '../types'
import { logDateRange } from '../log-filters'

const props = defineProps<{
  modelValue: LogFilters
  sources: string[]
  actions: LogActionOption[]
}>()
const emit = defineEmits<{ 'update:modelValue': [value: LogFilters] }>()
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
function children(source: string) {
  return props.actions.filter((item) => item.source === source)
}
function checked(source: string, action: string) {
  return (
    selectedSources.value.includes(source) ||
    selectedActions.value.includes(`${source}:${action}`)
  )
}
function update(sources: string[], actions: string[]) {
  emit('update:modelValue', {
    ...props.modelValue,
    sources: sources.length ? sources.join(',') : undefined,
    actions: actions.length ? actions.join(',') : undefined,
  })
}
function toggleSource(source: string, on: boolean) {
  update(
    on
      ? [...new Set([...selectedSources.value, source])]
      : selectedSources.value.filter((s) => s !== source),
    selectedActions.value.filter((a) => !a.startsWith(`${source}:`)),
  )
}
function toggleAction(source: string, action: string, on: boolean) {
  const full = selectedSources.value.includes(source)
  const sources = selectedSources.value.filter((s) => s !== source)
  const actions = new Set(selectedActions.value)
  if (full)
    for (const child of children(source))
      actions.add(`${source}:${child.action}`)
  const key = `${source}:${action}`
  if (on) actions.add(key)
  else actions.delete(key)
  const all = children(source)
  if (
    all.length &&
    all.every((child) => actions.has(`${source}:${child.action}`))
  ) {
    toggleSource(source, true)
    return
  }
  update(sources, [...actions])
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
      <span class="muted">{{ $t('adminLogs.sourcesHint') }}</span>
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
    <div
      class="filter-groups"
      :aria-label="$t('adminLogs.sources')"
    >
      <details
        v-for="source in sources"
        :key="source"
        class="filter-group"
      >
        <summary>
          <label
            class="checkbox-label"
            @click.stop
          >
            <input
              type="checkbox"
              :checked="selectedSources.includes(source)"
              :indeterminate="
                !selectedSources.includes(source) &&
                  selectedActions.some((a) => a.startsWith(`${source}:`))
              "
              @change="
                toggleSource(
                  source,
                  ($event.target as HTMLInputElement).checked,
                )
              "
            >
            {{ $t(`adminLogs.source.${source}`) }}
          </label>
        </summary>
        <div class="filter-children">
          <label
            v-for="item in children(source)"
            :key="item.action"
            class="checkbox-label"
          >
            <input
              type="checkbox"
              :checked="checked(source, item.action)"
              @change="
                toggleAction(
                  source,
                  item.action,
                  ($event.target as HTMLInputElement).checked,
                )
              "
            >
            <code>{{ item.action }}</code>
          </label>
          <span
            v-if="!children(source).length"
            class="muted"
          >{{
            $t('adminLogs.noActions')
          }}</span>
        </div>
      </details>
    </div>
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
.filter-row input {
  width: 145px;
  min-height: 30px;
  padding: 4px 7px;
}
.filter-row .muted {
  font-size: 0.75rem;
}
.filter-groups {
  display: flex;
  flex-wrap: wrap;
  align-items: start;
  gap: 8px 18px;
  margin-top: 10px;
}
.filter-group summary {
  cursor: pointer;
}
.filter-group summary .checkbox-label {
  display: inline-flex;
}
.checkbox-label {
  min-height: auto;
  gap: 6px;
}
.filter-children {
  display: grid;
  gap: 7px;
  padding: 10px 2px;
  max-height: 220px;
  overflow: auto;
}
.filter-children code {
  overflow-wrap: anywhere;
}
.filter-error {
  color: var(--danger);
}
</style>
