<script setup lang="ts">
import {
  computed,
  onMounted,
  onScopeDispose,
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
  auditLogGroup,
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
  showTypes?: boolean
}>()
const emit = defineEmits<{ 'update:modelValue': [value: LogFilters] }>()
const { t } = useI18n()
const from = ref<string | null>(null)
const to = ref<string | null>(null)
const actors = ref<PickedUser[]>([])
const search = ref('')
const open = ref(false)
const menuViewportWidth = ref(1000)
const menuId = useId()
const menuRef = ref<HTMLElement | null>(null)
const triggerRef = ref<ComponentPublicInstance | null>(null)
let restoreFocusAfterLeave = false
const range = computed(() => logDateRange(from.value ?? '', to.value ?? ''))
const menuWidth = computed(() => Math.min(1000, menuViewportWidth.value))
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
const actionKey = (source: string, action: string) =>
  `action:${source}:${action}`

type ActionOption = {
  kind: 'action'
  value: string
  label: string
  source: string
  action: string
  detail?: string
}
type CategoryOption = {
  kind: 'group' | 'source'
  value: AuditLogGroupId | string
  label: string
  children: ActionOption[]
}
type LogTypeOption = CategoryOption | ActionOption

const supportedGroups = computed(() =>
  props.groups?.length
    ? SUPPORTED_AUDIT_LOG_GROUPS.filter((group) =>
        props.groups?.includes(group),
      )
    : [...SUPPORTED_AUDIT_LOG_GROUPS],
)
const actionOptions = computed<ActionOption[]>(() =>
  props.actions.map((item) => ({
    kind: 'action',
    value: actionKey(item.source, item.action),
    label: item.action,
    source: item.source,
    action: item.action,
    detail: auditMode.value
      ? auditLogTypeLabel(item, t)
      : t(`adminLogs.source.${item.source}`),
  })),
)
const normalizedSearch = computed(() => search.value.trim().toLowerCase())
const categories = computed<CategoryOption[]>(() => {
  const actionsByCategory = new Map<string, ActionOption[]>()
  const keyForAction = (action: ActionOption) => {
    const group = auditMode.value ? auditLogGroup(action) : null
    if (group) return `group:${group}`
    return `source:${action.source}`
  }
  for (const action of actionOptions.value) {
    const key = keyForAction(action)
    actionsByCategory.set(key, [...(actionsByCategory.get(key) ?? []), action])
  }
  const result: CategoryOption[] = []
  if (auditMode.value) {
    for (const group of supportedGroups.value) {
      result.push({
        kind: 'group',
        value: group,
        label: t(`adminLogs.groups.${group}`),
        children: actionsByCategory.get(`group:${group}`) ?? [],
      })
    }
  }
  const sources = new Set(props.sources)
  for (const action of actionOptions.value) sources.add(action.source)
  for (const source of sources) {
    if (auditMode.value && (source === 'auth' || source === 'user')) continue
    result.push({
      kind: 'source',
      value: source,
      label: t(`adminLogs.source.${source}`),
      children: actionsByCategory.get(`source:${source}`) ?? [],
    })
  }
  return result
})
const filteredCategories = computed(() => {
  const query = normalizedSearch.value
  if (!query) return categories.value
  return categories.value.flatMap((category) => {
    const categoryMatch = category.label.toLowerCase().includes(query)
    const children = category.children.filter((child) =>
      [child.label, child.source, child.action].some((part) =>
        part.toLowerCase().includes(query),
      ),
    )
    return categoryMatch || children.length
      ? [
          {
            ...category,
            children: categoryMatch ? category.children : children,
          },
        ]
      : []
  })
})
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

function broadSelected(category: CategoryOption) {
  return category.kind === 'group'
    ? selectedGroups.value.includes(category.value as AuditLogGroupId)
    : selectedSources.value.includes(category.value)
}

function fullCategory(category: CategoryOption) {
  return (
    categories.value.find(
      (item) => item.kind === category.kind && item.value === category.value,
    ) ?? category
  )
}

function isActionSelected(option: ActionOption) {
  const group = auditMode.value ? auditLogGroup(option) : null
  return (
    selectedActions.value.includes(`${option.source}:${option.action}`) ||
    (group !== null && selectedGroups.value.includes(group)) ||
    selectedSources.value.includes(option.source)
  )
}

function isSelected(option: LogTypeOption) {
  if (option.kind === 'action') return isActionSelected(option)
  const category = fullCategory(option)
  const broad = broadSelected(category)
  const children = category.children
  return broad || (children.length > 0 && children.every(isActionSelected))
}

function isIndeterminate(category: CategoryOption) {
  const full = fullCategory(category)
  if (broadSelected(full)) return false
  const children = full.children
  const count = children.filter(isActionSelected).length
  return count > 0 && count < children.length
}

function updateSelection(option: LogTypeOption, checked: boolean) {
  const groups = new Set(selectedGroups.value)
  const sources = new Set(selectedSources.value)
  const actions = new Set(selectedActions.value)
  if (option.kind !== 'action') {
    const category = fullCategory(option)
    const broadKey = category.value
    if (option.kind === 'group') {
      if (checked) groups.add(broadKey as AuditLogGroupId)
      else groups.delete(broadKey as AuditLogGroupId)
    } else if (checked) sources.add(broadKey)
    else sources.delete(broadKey)
    for (const child of category.children)
      actions.delete(`${child.source}:${child.action}`)
  } else {
    const category = categories.value.find((item) =>
      item.children.some((child) => child.value === option.value),
    )
    if (checked) actions.add(`${option.source}:${option.action}`)
    else if (category && broadSelected(category)) {
      if (category.kind === 'group')
        groups.delete(category.value as AuditLogGroupId)
      else sources.delete(category.value)
      for (const child of category.children) {
        if (child.value !== option.value)
          actions.add(`${child.source}:${child.action}`)
      }
      actions.delete(`${option.source}:${option.action}`)
    } else actions.delete(`${option.source}:${option.action}`)
  }
  emitFilters({
    groups: [...groups].join(','),
    sources: sources.size ? [...sources].join(',') : undefined,
    actions: actions.size ? [...actions].join(',') : undefined,
  })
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
  updateMenuViewportWidth()
  menuRef.value
    ?.querySelector<HTMLInputElement>('.log-type-search input')
    ?.focus()
})
function updateMenuViewportWidth() {
  const triggerElement = triggerRef.value?.$el
  const triggerLeft =
    triggerElement instanceof HTMLElement
      ? triggerElement.getBoundingClientRect().left
      : 0
  menuViewportWidth.value = Math.max(
    1,
    Math.min(1000, window.innerWidth - triggerLeft - 24),
  )
}
onMounted(() => {
  updateMenuViewportWidth()
  window.addEventListener('resize', updateMenuViewportWidth)
})
onScopeDispose(() => {
  if (typeof window !== 'undefined')
    window.removeEventListener('resize', updateMenuViewportWidth)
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
      <div v-if="props.showTypes !== false" class="log-type-filter">
        <span>{{ $t('adminLogs.sources') }}</span>
        <div class="log-type-select">
          <NPopover
            v-model:show="open"
            trigger="click"
            placement="bottom-start"
            :show-arrow="false"
            :width="menuWidth"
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
                <section
                  v-for="category in filteredCategories"
                  :key="`${category.kind}:${category.value}`"
                  class="log-type-category"
                  role="group"
                  :aria-label="category.label"
                >
                  <NCheckbox
                    class="log-type-option log-type-heading"
                    :checked="isSelected(category)"
                    :indeterminate="isIndeterminate(category)"
                    :data-selected="isSelected(category)"
                    @update:checked="updateSelection(category, $event)"
                  >
                    <span class="log-option-label">{{ category.label }}</span>
                  </NCheckbox>
                  <div class="log-type-children">
                    <NCheckbox
                      v-for="option in category.children"
                      :key="option.value"
                      class="log-type-option log-type-child"
                      :checked="isSelected(option)"
                      :data-selected="isSelected(option)"
                      @update:checked="updateSelection(option, $event)"
                    >
                      <span class="log-option-label">{{ option.label }}</span>
                    </NCheckbox>
                  </div>
                </section>
                <p v-if="!filteredCategories.length" class="log-option-empty">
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
  width: 100%;
  max-width: 100%;
}
.log-type-search {
  margin-bottom: 8px;
}
.log-type-list {
  display: flex;
  gap: 0;
  max-height: 360px;
  overflow: auto;
  padding: 2px;
}
.log-type-category {
  flex: 0 0 178px;
  min-width: 0;
  padding: 0 10px;
  border-right: 1px solid var(--border);
}
.log-type-category:first-child {
  padding-left: 2px;
}
.log-type-category:last-of-type {
  border-right: 0;
}
.log-type-children {
  display: grid;
  gap: 2px;
  padding-left: 18px;
}
.log-type-option {
  min-width: 0;
  align-items: flex-start;
  border-radius: 6px;
  padding: 5px 6px;
}
.log-type-heading {
  width: 100%;
  margin-bottom: 5px;
  font-weight: 600;
}
.log-type-child {
  width: 100%;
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
    max-height: min(58vh, 360px);
  }
  .log-type-category {
    flex-basis: 165px;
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
