<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  buildOperationTree,
  collectKeys,
  collectOperations,
  filterOperationTree,
  flattenOperationTree,
  highlightParts,
  rangeBetween,
  searchTokens,
  type OperationTreeItem,
  type OperationTreeNode,
} from '../operation-tree'

const props = withDefaults(
  defineProps<{
    items: readonly OperationTreeItem[]
    modelValue: readonly string[]
    /** Accessible name of the tree. */
    label: string
    disabled?: boolean
    /** Show removable tags for the current selection. */
    showSelected?: boolean
    /** Expand every branch initially when the catalog is at most this large. */
    autoExpandLimit?: number
  }>(),
  { disabled: false, showSelected: false, autoExpandLimit: 30 },
)
const emit = defineEmits<{ 'update:modelValue': [value: string[]] }>()
const { t } = useI18n()

const tagLimit = 12
const query = ref('')
const expandedKeys = ref(new Set<string>())
/** Selection while a drag gesture paints; committed once on pointer release. */
const pending = ref<Set<string> | null>(null)
let paintState: boolean | null = null
let anchor: { id: string; state: boolean } | null = null
let suppressClick = false
let initialized = false

const tree = computed(() => buildOperationTree(props.items))
const tokens = computed(() => searchTokens(query.value))
const searching = computed(() => tokens.value.length > 0)
const filtered = computed(() => filterOperationTree(tree.value, tokens.value))
const isExpanded = (node: OperationTreeNode) =>
  searching.value || expandedKeys.value.has(node.key)
const rows = computed(() => flattenOperationTree(filtered.value, isExpanded))
const ids = (items: readonly OperationTreeItem[]) =>
  items.filter((item) => !item.disabled).map((item) => item.operationId)
const visibleOrder = computed(() =>
  ids(collectOperations(filtered.value, isExpanded)),
)
const matchIds = computed(() => ids(collectOperations(filtered.value)))
const allIds = computed(() => ids(props.items))
const knownIds = computed(
  () => new Set(props.items.map((item) => item.operationId)),
)
const branchKeys = computed(() =>
  collectKeys(tree.value).filter((key) => key !== ''),
)
const selected = computed(() => pending.value ?? new Set(props.modelValue))
const countSelected = (list: readonly string[]) =>
  list.filter((id) => selected.value.has(id)).length
const selectedCount = computed(() => countSelected(allIds.value))
const matchSelectedCount = computed(() => countSelected(matchIds.value))
const selectedItems = computed(() =>
  props.items.filter(
    (item) => !item.disabled && selected.value.has(item.operationId),
  ),
)
const allExpanded = computed(
  () =>
    branchKeys.value.length > 0 &&
    branchKeys.value.every((key) => expandedKeys.value.has(key)),
)

watch(
  tree,
  () => {
    if (initialized || !props.items.length) return
    initialized = true
    if (allIds.value.length <= props.autoExpandLimit)
      expandedKeys.value = new Set(branchKeys.value)
  },
  { immediate: true },
)

const methodClass = (method: string) => `method-${method.toLowerCase()}`
const isParam = (segment: string) => /^(\{.*\}|:.+)$/.test(segment)
const segments = (label: string) => (label === '/' ? ['/'] : label.split('/'))
const duplicateMethods = (node: OperationTreeNode) => {
  const seen = new Set<string>()
  const duplicates = new Set<string>()
  for (const item of node.operations) {
    const method = item.method.toUpperCase()
    if (seen.has(method)) duplicates.add(method)
    seen.add(method)
  }
  return duplicates
}
const chipName = (item: OperationTreeItem) =>
  `${item.method.toUpperCase()} ${item.path} · ${item.operationId}`
const chipTitle = (item: OperationTreeItem) =>
  [item.operationId, item.detail].filter(Boolean).join(' · ')

const branchStates = computed(() => {
  const states = new Map<string, { total: number; count: number }>()
  for (const { node } of rows.value) {
    const list = ids(collectOperations([node]))
    states.set(node.key, { total: list.length, count: countSelected(list) })
  }
  return states
})
const branchState = (node: OperationTreeNode) =>
  branchStates.value.get(node.key) ?? { total: 0, count: 0 }

function withState(
  list: readonly string[],
  state: boolean,
  base: ReadonlySet<string> = selected.value,
) {
  const next = new Set(base)
  for (const id of list) {
    if (state) next.add(id)
    else next.delete(id)
  }
  return next
}

function commit(next: ReadonlySet<string>) {
  const value = [
    ...new Set([
      ...props.items
        .map((item) => item.operationId)
        .filter((id) => next.has(id)),
      ...props.modelValue.filter(
        (id) => next.has(id) && !knownIds.value.has(id),
      ),
    ]),
  ]
  if (
    value.length === props.modelValue.length &&
    value.every((id, index) => id === props.modelValue[index])
  )
    return
  emit('update:modelValue', value)
}

function stopPaint() {
  window.removeEventListener('pointerup', finishPaint)
  window.removeEventListener('pointercancel', finishPaint)
  window.removeEventListener('blur', finishPaint)
}

function finishPaint() {
  stopPaint()
  const next = pending.value
  paintState = null
  pending.value = null
  if (next) commit(next)
  // The release may land outside the chip, where no click follows.
  window.setTimeout(() => {
    suppressClick = false
  })
}

function onChipPointerDown(event: PointerEvent, item: OperationTreeItem) {
  if (props.disabled || item.disabled || event.button !== 0) return
  if (event.shiftKey) {
    event.preventDefault()
    return
  }
  if (event.pointerType === 'touch' || event.ctrlKey || event.metaKey) return
  event.preventDefault()
  ;(event.currentTarget as HTMLElement).focus({ preventScroll: true })
  const state = !selected.value.has(item.operationId)
  paintState = state
  anchor = { id: item.operationId, state }
  pending.value = withState([item.operationId], state)
  suppressClick = true
  window.addEventListener('pointerup', finishPaint)
  window.addEventListener('pointercancel', finishPaint)
  window.addEventListener('blur', finishPaint)
}

function onChipPointerEnter(item: OperationTreeItem) {
  if (paintState === null || !pending.value || item.disabled) return
  pending.value = withState([item.operationId], paintState, pending.value)
}

function onChipClick(event: MouseEvent, item: OperationTreeItem) {
  if (suppressClick) {
    suppressClick = false
    return
  }
  if (props.disabled || item.disabled) return
  if (event.shiftKey && anchor) {
    commit(
      withState(
        rangeBetween(visibleOrder.value, anchor.id, item.operationId),
        anchor.state,
      ),
    )
    return
  }
  const state = !selected.value.has(item.operationId)
  anchor = { id: item.operationId, state }
  commit(withState([item.operationId], state))
}

function toggleBranch(node: OperationTreeNode) {
  const list = ids(collectOperations([node]))
  commit(withState(list, countSelected(list) < list.length))
}

function setMatches(state: boolean) {
  commit(withState(matchIds.value, state))
}

function toggleExpanded(node: OperationTreeNode) {
  if (searching.value || !node.children.length) return
  const next = new Set(expandedKeys.value)
  if (next.has(node.key)) next.delete(node.key)
  else next.add(node.key)
  expandedKeys.value = next
}

function toggleExpandAll() {
  expandedKeys.value = allExpanded.value ? new Set() : new Set(branchKeys.value)
}

onBeforeUnmount(stopPaint)
</script>

<template>
  <div class="op-tree" :class="{ 'is-disabled': disabled }">
    <div class="op-tree-toolbar">
      <label class="op-tree-search">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
        <input
          v-model="query"
          type="search"
          autocomplete="off"
          spellcheck="false"
          :placeholder="t('operationTree.search')"
          :aria-label="t('operationTree.search')"
          @keydown.esc="query = ''"
        />
      </label>
      <div class="op-tree-actions">
        <span class="op-tree-count" aria-live="polite">{{
          t('operationTree.selected', {
            n: selectedCount,
            total: allIds.length,
          })
        }}</span>
        <button
          type="button"
          class="op-tree-action"
          :disabled="disabled || matchSelectedCount === matchIds.length"
          @click="setMatches(true)"
        >
          {{
            t(
              searching
                ? 'operationTree.selectMatches'
                : 'operationTree.selectAll',
            )
          }}
        </button>
        <button
          type="button"
          class="op-tree-action"
          :disabled="disabled || matchSelectedCount === 0"
          @click="setMatches(false)"
        >
          {{
            t(searching ? 'operationTree.clearMatches' : 'operationTree.clear')
          }}
        </button>
        <button
          type="button"
          class="op-tree-action"
          :disabled="searching || !branchKeys.length"
          @click="toggleExpandAll"
        >
          {{
            t(
              allExpanded
                ? 'operationTree.collapseAll'
                : 'operationTree.expandAll',
            )
          }}
        </button>
      </div>
    </div>
    <div v-if="showSelected && selectedItems.length" class="op-tree-tags">
      <button
        v-for="item in selectedItems.slice(0, tagLimit)"
        :key="item.operationId"
        type="button"
        class="op-tag"
        :class="methodClass(item.method)"
        :title="chipTitle(item)"
        :aria-label="t('operationTree.remove', { name: chipName(item) })"
        :disabled="disabled"
        @click="commit(withState([item.operationId], false))"
      >
        <b>{{ item.method.toUpperCase() }}</b>
        <span class="op-tag-path">{{ item.path }}</span>
        <span class="op-tag-x" aria-hidden="true">×</span>
      </button>
      <span v-if="selectedItems.length > tagLimit" class="op-tag-more">
        {{ t('operationTree.more', { n: selectedItems.length - tagLimit }) }}
      </span>
    </div>
    <div class="op-tree-body" role="group" :aria-label="label">
      <p v-if="!rows.length" class="op-tree-empty">
        {{ t(searching ? 'operationTree.noMatch' : 'operationTree.empty') }}
      </p>
      <div
        v-for="row in rows"
        :key="row.node.key"
        class="op-row"
        :style="{ '--depth': row.depth }"
      >
        <button
          v-if="row.node.children.length"
          type="button"
          class="op-toggle"
          :class="{ open: row.expanded }"
          :aria-expanded="row.expanded"
          :aria-label="
            t(
              row.expanded ? 'operationTree.collapse' : 'operationTree.expand',
              {
                path: row.node.key,
              },
            )
          "
          :disabled="searching"
          @click="toggleExpanded(row.node)"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="m9 6 6 6-6 6" />
          </svg>
        </button>
        <span v-else class="op-toggle" aria-hidden="true" />
        <input
          v-if="branchState(row.node).total"
          type="checkbox"
          class="op-check"
          :checked="branchState(row.node).count === branchState(row.node).total"
          :indeterminate="
            branchState(row.node).count > 0 &&
            branchState(row.node).count < branchState(row.node).total
          "
          :disabled="disabled"
          :aria-label="t('operationTree.toggleBranch', { path: row.node.key })"
          @change="toggleBranch(row.node)"
        />
        <span v-else class="op-check" aria-hidden="true" />
        <div class="op-content">
          <span
            class="op-label"
            :class="{ branch: row.node.children.length }"
            :title="row.node.key"
            @click="toggleExpanded(row.node)"
          >
            <template
              v-for="(segment, index) in segments(row.node.label)"
              :key="index"
            >
              <span v-if="index" class="op-sep">/</span>
              <span :class="{ 'op-param': isParam(segment) }"
                ><template
                  v-for="(part, partIndex) in highlightParts(segment, tokens)"
                  :key="partIndex"
                  ><mark v-if="part.match">{{ part.text }}</mark
                  ><template v-else>{{ part.text }}</template></template
                ></span
              >
            </template>
          </span>
          <span v-if="row.node.operations.length" class="op-methods">
            <button
              v-for="item in row.node.operations"
              :key="item.operationId"
              type="button"
              class="op-chip"
              :class="[
                methodClass(item.method),
                { on: selected.has(item.operationId) },
              ]"
              :data-operation-id="item.operationId"
              :aria-pressed="
                item.disabled ? undefined : selected.has(item.operationId)
              "
              :aria-disabled="item.disabled || undefined"
              :aria-label="chipName(item)"
              :title="chipTitle(item)"
              :disabled="disabled"
              @pointerdown="onChipPointerDown($event, item)"
              @pointerenter="onChipPointerEnter(item)"
              @click="onChipClick($event, item)"
            >
              <svg
                v-if="selected.has(item.operationId)"
                class="op-chip-check"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path d="m5 12.5 4.5 4.5L19 7.5" />
              </svg>
              {{ item.method.toUpperCase() }}
              <span
                v-if="duplicateMethods(row.node).has(item.method.toUpperCase())"
                class="op-chip-id"
                >{{ item.operationId }}</span
              >
              <sup v-if="item.badge" class="op-chip-badge">{{
                item.badge
              }}</sup>
            </button>
          </span>
        </div>
        <span v-if="row.node.children.length" class="op-count">
          {{ branchState(row.node).count }}/{{ branchState(row.node).total }}
        </span>
      </div>
    </div>
    <p class="op-tree-hint">{{ t('operationTree.hint') }}</p>
  </div>
</template>

<style scoped>
.op-tree {
  --op-indent: 20px;
  display: grid;
  min-width: 0;
  overflow: hidden;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--surface);
}
.op-tree-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
  padding: 10px;
  border-bottom: 1px solid var(--border);
  background: color-mix(in srgb, var(--surface-muted) 55%, var(--surface));
}
.op-tree-search {
  position: relative;
  display: block;
  flex: 1 1 220px;
  min-width: 0;
}
.op-tree-search svg {
  position: absolute;
  top: 50%;
  left: 10px;
  width: 15px;
  height: 15px;
  transform: translateY(-50%);
  fill: none;
  stroke: var(--muted);
  stroke-width: 2;
  stroke-linecap: round;
  pointer-events: none;
}
.op-tree-search input {
  width: 100%;
  min-height: 32px;
  padding: 6px 10px 6px 32px;
  border-radius: 8px;
  font-size: 0.85rem;
  transition:
    border-color 0.15s ease,
    box-shadow 0.15s ease;
}
.op-tree-search input:focus {
  border-color: var(--primary);
  outline: none;
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--primary) 18%, transparent);
}
.op-tree-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.op-tree-count {
  margin-right: 4px;
  color: var(--muted);
  font-size: 0.78rem;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.op-tree-action {
  min-height: 28px;
  padding: 3px 10px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--surface-raised);
  color: var(--text);
  font-size: 0.78rem;
  cursor: pointer;
  transition:
    background-color 0.15s ease,
    border-color 0.15s ease;
}
.op-tree-action:not(:disabled):hover {
  border-color: color-mix(in srgb, var(--primary) 45%, var(--border));
  background: var(--surface-muted);
}
.op-tree-action:disabled {
  cursor: not-allowed;
  opacity: 0.5;
}
.op-tree-tags {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  padding: 8px 10px;
  border-bottom: 1px solid var(--border);
}
.op-tag {
  --chip: #64748b;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 100%;
  min-height: 24px;
  padding: 2px 6px 2px 8px;
  border: 1px solid color-mix(in srgb, var(--chip) 35%, transparent);
  border-radius: 999px;
  background: color-mix(in srgb, var(--chip) 10%, transparent);
  color: var(--text);
  font-size: 0.74rem;
  cursor: pointer;
}
.op-tag b {
  color: color-mix(in srgb, var(--chip) 80%, var(--text));
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
  font-size: 0.68rem;
}
.op-tag-path {
  min-width: 0;
  overflow: hidden;
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.op-tag-x {
  color: var(--muted);
  font-size: 0.9rem;
  line-height: 1;
}
.op-tag:not(:disabled):hover .op-tag-x {
  color: #dc2626;
}
.op-tag-more {
  color: var(--muted);
  font-size: 0.75rem;
}
.op-tree-body {
  max-height: min(62vh, 560px);
  padding: 6px;
  overflow: auto;
  overscroll-behavior: contain;
}
.op-tree-empty {
  margin: 0;
  padding: 24px 0;
  color: var(--muted);
  font-size: 0.85rem;
  text-align: center;
}
.op-row {
  position: relative;
  display: grid;
  grid-template-columns: 22px 22px minmax(0, 1fr) auto;
  align-items: center;
  gap: 2px;
  min-height: 34px;
  padding: 3px 8px 3px calc(var(--depth) * var(--op-indent) + 2px);
  border-radius: 7px;
  transition: background-color 0.12s ease;
}
.op-row::before {
  position: absolute;
  top: 0;
  bottom: 0;
  left: 2px;
  width: calc(var(--depth) * var(--op-indent));
  background: repeating-linear-gradient(
    90deg,
    transparent 0 10px,
    var(--border) 10px 11px,
    transparent 11px var(--op-indent)
  );
  content: '';
  pointer-events: none;
}
.op-row:hover {
  background: color-mix(in srgb, var(--surface-muted) 70%, transparent);
}
.op-toggle {
  display: inline-grid;
  place-items: center;
  width: 22px;
  height: 22px;
  padding: 0;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: var(--muted);
}
button.op-toggle {
  cursor: pointer;
}
button.op-toggle:not(:disabled):hover {
  background: var(--surface-muted);
  color: var(--text);
}
button.op-toggle:disabled {
  cursor: default;
  opacity: 0.55;
}
.op-toggle svg {
  width: 14px;
  height: 14px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2.4;
  stroke-linecap: round;
  stroke-linejoin: round;
  transition: transform 0.15s ease;
}
.op-toggle.open svg {
  transform: rotate(90deg);
}
.op-check {
  justify-self: center;
  width: 15px;
  height: 15px;
  margin: 0;
  padding: 0;
  accent-color: var(--primary);
  cursor: pointer;
}
.op-content {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 10px;
  min-width: 0;
  padding-left: 4px;
}
.op-label {
  min-width: 0;
  overflow-wrap: anywhere;
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
  font-size: 0.82rem;
  font-weight: 600;
}
.op-label.branch {
  cursor: pointer;
}
.op-sep {
  margin: 0 1px;
  color: var(--muted);
  font-weight: 400;
}
.op-param {
  color: color-mix(in srgb, #d97706 75%, var(--text));
  font-weight: 500;
}
.op-label mark {
  border-radius: 3px;
  background: color-mix(in srgb, #facc15 45%, transparent);
  color: inherit;
}
.op-methods {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 4px;
}
.op-chip {
  --chip: #64748b;
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  min-height: 22px;
  padding: 1px 8px;
  border: 1px solid color-mix(in srgb, var(--chip) 45%, transparent);
  border-radius: 999px;
  background: transparent;
  color: color-mix(in srgb, var(--chip) 78%, var(--text));
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
  font-size: 0.68rem;
  font-weight: 700;
  letter-spacing: 0.03em;
  line-height: 1.2;
  cursor: pointer;
  user-select: none;
  transition:
    background-color 0.12s ease,
    border-color 0.12s ease,
    color 0.12s ease,
    box-shadow 0.12s ease;
}
.op-chip:not(:disabled):not([aria-disabled='true']):hover {
  background: color-mix(in srgb, var(--chip) 14%, transparent);
}
.op-chip.on {
  border-color: var(--chip);
  background: var(--chip);
  color: #fff;
  box-shadow: 0 1px 3px color-mix(in srgb, var(--chip) 40%, transparent);
}
.op-chip.on:not(:disabled):hover {
  background: color-mix(in srgb, var(--chip) 88%, #000);
}
.op-chip:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: 2px;
}
.op-chip[aria-disabled='true'] {
  border-style: dashed;
  cursor: not-allowed;
  opacity: 0.5;
}
.op-chip:disabled {
  cursor: not-allowed;
  opacity: 0.6;
}
.op-chip-check {
  width: 11px;
  height: 11px;
  margin-left: -2px;
  fill: none;
  stroke: currentColor;
  stroke-width: 3;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.op-chip-id {
  font-weight: 500;
  letter-spacing: 0;
  opacity: 0.85;
}
.op-chip-badge {
  top: 0;
  padding: 0 3px;
  border-radius: 4px;
  background: color-mix(in srgb, currentColor 18%, transparent);
  font-size: 0.6rem;
  line-height: 1.3;
}
.method-get {
  --chip: #16a34a;
}
.method-post {
  --chip: #2563eb;
}
.method-put {
  --chip: #d97706;
}
.method-patch {
  --chip: #9333ea;
}
.method-delete {
  --chip: #dc2626;
}
.method-head,
.method-options {
  --chip: #0891b2;
}
.op-count {
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--surface-muted);
  color: var(--muted);
  font-size: 0.7rem;
  font-variant-numeric: tabular-nums;
}
.op-tree-hint {
  margin: 0;
  padding: 7px 12px;
  border-top: 1px solid var(--border);
  color: var(--muted);
  font-size: 0.74rem;
}
.is-disabled .op-tree-body {
  opacity: 0.75;
}
@media (max-width: 640px) {
  .op-tree {
    --op-indent: 14px;
  }
  .op-row {
    grid-template-columns: 22px 22px minmax(0, 1fr);
  }
  .op-count {
    display: none;
  }
}
@media (prefers-reduced-motion: reduce) {
  .op-tree * {
    transition: none !important;
  }
}
</style>
