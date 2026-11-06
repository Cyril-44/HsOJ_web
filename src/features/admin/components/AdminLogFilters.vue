<script setup lang="ts">
import {
  computed,
  nextTick,
  ref,
  useId,
  watch,
  type ComponentPublicInstance,
} from 'vue'
import { NButton, NCheckbox, NDatePicker, NInput, NPopover } from 'naive-ui'
import { useI18n } from 'vue-i18n'
import UserPicker, { type PickedUser } from '../../user/UserPicker.vue'
import type { LogActionOption, LogFilters } from '../types'
import { logDateRange } from '../log-filters'
import {
  auditLogTypeLabel,
  SUPPORTED_AUDIT_LOG_GROUPS,
  isAuditLogGroupId,
} from '../log-presentation'
import type { AuditLogGroupId } from '../log-presentation'

const props = defineProps<{
  modelValue: LogFilters
  mode: 'audit' | 'operations'
  sources: string[]
  actions: LogActionOption[]
  groups?: string[]
}>()
const emit = defineEmits<{ 'update:modelValue': [value: LogFilters] }>()
const { t } = useI18n()
const from = ref<string | null>(null)
const to = ref<string | null>(null)
const actors = ref<PickedUser[]>([])
const search = ref('')
const open = ref(false)
const menuId = useId()
const menuRef = ref<HTMLElement | null>(null)
const triggerRef = ref<ComponentPublicInstance | null>(null)
let restoreFocusAfterLeave = false
const range = computed(() => logDateRange(from.value ?? '', to.value ?? ''))
const auditMode = computed(() => props.mode === 'audit')
const selectedGroups = computed(() =>
  (props.modelValue.groups?.split(',') ?? []).filter(isAuditLogGroupId),
)
const selectedSources = computed(
  () => props.modelValue.sources?.split(',') ?? [],
)
const selectedActions = computed(
  () => props.modelValue.actions?.split(',') ?? [],
)
const sourceKey = (source: string) => `source:${source}`
const actionKey = (source: string, action: string) =>
  `action:${source}:${action}`

type GroupOption = {
  kind: 'group'
  value: AuditLogGroupId
  label: string
  detail?: string
}

type ListOption = {
  kind: 'source' | 'action'
  value: string
  label: string
  detail?: string
}

type LogTypeOption = GroupOption | ListOption

const supportedGroups = computed(() =>
  props.groups?.length
    ? SUPPORTED_AUDIT_LOG_GROUPS.filter((group) =>
        props.groups?.includes(group),
      )
    : [...SUPPORTED_AUDIT_LOG_GROUPS],
)
const groupOptions = computed<LogTypeOption[]>(() =>
  auditMode.value
    ? supportedGroups.value.map((group) => ({
        kind: 'group',
        value: group,
        label: t(`adminLogs.groups.${group}`),
      }))
    : [],
)
const sourceOptions = computed<LogTypeOption[]>(() =>
  props.sources
    .filter(
      (source) => !auditMode.value || (source !== 'auth' && source !== 'user'),
    )
    .map((source) => ({
      kind: 'source',
      value: sourceKey(source),
      label: t(`adminLogs.source.${source}`),
    })),
)
const actionOptions = computed<LogTypeOption[]>(() =>
  props.actions.map((item) => ({
    kind: 'action',
    value: actionKey(item.source, item.action),
    label: item.action,
    detail: auditMode.value
      ? auditLogTypeLabel(item, t)
      : t(`adminLogs.source.${item.source}`),
  })),
)
const normalizedSearch = computed(() => search.value.trim().toLowerCase())
const filteredLogTypes = computed(() =>
  [
    ...groupOptions.value,
    ...sourceOptions.value,
    ...actionOptions.value,
  ].filter(
    (option) =>
      !normalizedSearch.value ||
      [option.label, option.detail, option.value]
        .filter((part): part is string => Boolean(part))
        .some((part) => part.toLowerCase().includes(normalizedSearch.value)),
  ),
)
const selectedLabels = computed(() => [
  ...selectedGroups.value.map((group) => t(`adminLogs.groups.${group}`)),
  ...selectedSources.value.map((source) => t(`adminLogs.source.${source}`)),
  ...selectedActions.value.map((action) =>
    action.split(':').slice(1).join(':'),
  ),
])
const selectedSummary = computed(() => {
  if (!selectedLabels.value.length) return t('adminLogs.sourcesHint')
  const visible = selectedLabels.value.slice(0, 2).join(', ')
  const hidden = selectedLabels.value.length - 2
  return hidden > 0 ? `${visible} +${hidden}` : visible
})

function emitFilters(next: LogFilters) {
  emit('update:modelValue', {
    ...props.modelValue,
    ...next,
    groups: auditMode.value && next.groups?.length ? next.groups : undefined,
    sources: next.sources?.length ? next.sources : undefined,
    actions: next.actions?.length ? next.actions : undefined,
  })
}

function updateSelection(option: LogTypeOption, checked: boolean) {
  const groups = new Set(selectedGroups.value)
  const sources = new Set(selectedSources.value)
  const actions = new Set(selectedActions.value)
  if (option.kind === 'group') {
    if (checked) groups.add(option.value)
    else groups.delete(option.value)
  } else if (option.kind === 'source') {
    const source = option.value.slice('source:'.length)
    if (checked) sources.add(source)
    else sources.delete(source)
  } else {
    const action = option.value.slice('action:'.length)
    if (checked) actions.add(action)
    else actions.delete(action)
  }
  emitFilters({
    groups: [...groups].join(','),
    sources: sources.size ? [...sources].join(',') : undefined,
    actions: actions.size ? [...actions].join(',') : undefined,
  })
}

function isSelected(option: LogTypeOption) {
  if (option.kind === 'group') {
    return selectedGroups.value.includes(option.value)
  }
  if (option.kind === 'source') {
    return selectedSources.value.includes(option.value.slice('source:'.length))
  }
  return selectedActions.value.includes(option.value.slice('action:'.length))
}

function closeMenu(returnFocus: boolean) {
  restoreFocusAfterLeave = returnFocus
  open.value = false
}

function handleMenuAfterLeave() {
  if (!restoreFocusAfterLeave) return
  restoreFocusAfterLeave = false
  const triggerElement = triggerRef.value?.$el
  if (triggerElement instanceof HTMLButtonElement) triggerElement.focus()
}

watch(open, async (opened) => {
  if (!opened) return
  await nextTick()
  menuRef.value
    ?.querySelector<HTMLInputElement>('.log-type-search input')
    ?.focus()
})
watch(
  [from, to, actors],
  () => {
    if (!range.value) return
    emitFilters({
      ...props.modelValue,
      ...range.value,
      actorIds: actors.value.length
        ? actors.value.map((user) => user.id).join(',')
        : undefined,
    })
  },
  { deep: true },
)

function reset() {
  from.value = null
  to.value = null
  actors.value = []
  search.value = ''
  emit('update:modelValue', {})
}
</script>

<template>
  <div class="log-filters">
    <div class="filter-row">
      <div class="log-type-filter">
        <span>{{ $t('adminLogs.sources') }}</span>
        <div class="log-type-select">
          <NPopover
            v-model:show="open"
            trigger="click"
            placement="bottom-start"
            :show-arrow="false"
            :width="320"
            :internal-on-after-leave="handleMenuAfterLeave"
            @clickoutside="closeMenu(false)"
          >
            <template #trigger>
              <NButton
                ref="triggerRef"
                class="log-type-trigger"
                size="small"
                secondary
                :aria-expanded="open"
                aria-haspopup="dialog"
                :aria-controls="menuId"
              >
                <span class="log-type-label">{{ selectedSummary }}</span>
                <span class="log-type-caret" aria-hidden="true">▾</span>
              </NButton>
            </template>
            <div
              :id="menuId"
              ref="menuRef"
              class="log-type-menu"
              role="group"
              :aria-label="$t('adminLogs.sources')"
              @keydown.escape.capture.prevent.stop="closeMenu(true)"
            >
              <NInput
                v-model:value="search"
                class="log-type-search"
                size="small"
                clearable
                :placeholder="$t('adminLogs.typeSearch')"
              />
              <div class="log-type-list">
                <NCheckbox
                  v-for="option in filteredLogTypes"
                  :key="option.value"
                  class="log-type-option"
                  :checked="isSelected(option)"
                  :data-selected="isSelected(option)"
                  @update:checked="updateSelection(option, $event)"
                >
                  <span class="log-option-text">
                    <span class="log-option-label">{{ option.label }}</span>
                    <span v-if="option.detail" class="log-option-detail">{{
                      option.detail
                    }}</span>
                  </span>
                </NCheckbox>
                <p v-if="!filteredLogTypes.length" class="log-option-empty">
                  {{ $t('common.empty') }}
                </p>
              </div>
            </div>
          </NPopover>
        </div>
      </div>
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
        <span class="date-separator" aria-hidden="true">–</span>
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
.filter-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
.log-type-filter,
.date-filter,
.actor-filter {
  display: flex;
  align-items: center;
  gap: 8px;
}
.log-type-select {
  width: min(360px, 42vw);
  min-width: 236px;
}
.log-type-trigger {
  width: 100%;
  justify-content: space-between;
}
.log-type-label {
  display: block;
  max-width: 30vw;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.log-type-caret {
  flex: 0 0 auto;
  color: var(--muted);
  transition:
    transform 0.15s ease,
    color 0.15s ease;
}
.log-type-trigger[aria-expanded='true'] .log-type-caret {
  transform: rotate(180deg);
}
.log-type-menu {
  max-width: min(320px, calc(100vw - 24px));
}
.log-type-search {
  margin-bottom: 8px;
}
.log-type-list {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
  max-height: 260px;
  overflow: auto;
  padding: 2px;
}
.log-type-option {
  min-width: 0;
  align-items: flex-start;
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 7px 8px;
}
.log-type-option[data-selected='true'] {
  border-color: color-mix(in srgb, var(--primary) 45%, var(--border));
  background: color-mix(in srgb, var(--primary) 9%, transparent);
}
.log-type-option :deep(.n-checkbox__label) {
  min-width: 0;
}
.log-option-text {
  display: grid;
  min-width: 0;
  gap: 2px;
}
.log-option-label,
.log-option-detail {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.log-option-detail {
  color: var(--muted);
  font-size: 0.72rem;
}
.log-option-empty {
  grid-column: 1 / -1;
  margin: 8px 0;
  color: var(--muted);
  font-size: 0.78rem;
  text-align: center;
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
  .log-type-filter,
  .date-filter,
  .actor-filter,
  .log-type-select,
  .actor-select {
    width: 100%;
  }
  .log-type-select {
    min-width: 0;
  }
  .log-type-label {
    max-width: calc(100vw - 118px);
  }
  .log-type-list {
    grid-template-columns: 1fr;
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
