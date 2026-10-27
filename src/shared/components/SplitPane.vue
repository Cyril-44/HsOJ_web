<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useId } from 'vue'

const props = withDefaults(
  defineProps<{
    storageKey: string
    minLeft?: number
    minRight?: number
    minViewportWidth?: number
    defaultRatio?: number
    collapsible?: boolean
  }>(),
  {
    minLeft: 200,
    minRight: 360,
    minViewportWidth: 900,
    defaultRatio: 0.24,
    collapsible: false,
  },
)
const container = ref<HTMLDivElement>()
const leftId = useId()
function loadRatio() {
  const value = localStorage.getItem(props.storageKey)
  const stored = value === null ? NaN : Number(value)
  return Number.isFinite(stored) &&
    ((stored === 0 && props.collapsible) || (stored >= 0.1 && stored <= 0.9))
    ? stored
    : props.defaultRatio
}
const ratio = ref(loadRatio())
const width = ref(0)
const stacked = ref(false)
const dragging = ref(false)
const collapsed = computed(
  () => props.collapsible && ratio.value === 0 && !stacked.value,
)
const maximum = computed(() => Math.max(0, width.value - props.minRight - 12))
const minimum = computed(() => Math.min(props.minLeft, maximum.value))
const leftWidth = computed(() =>
  collapsed.value
    ? 0
    : Math.min(
        maximum.value,
        Math.max(minimum.value, ratio.value * width.value),
      ),
)
let lastOpenRatio = ratio.value || props.defaultRatio || 0.42
let observer: ResizeObserver | undefined
let pointerId: number | undefined
let startX = 0,
  startWidth = 0
function persist() {
  localStorage.setItem(props.storageKey, String(ratio.value))
}
function assignWidth(value: number) {
  if (props.collapsible && value < Math.min(40, minimum.value / 2))
    ratio.value = 0
  else
    ratio.value =
      Math.min(maximum.value, Math.max(minimum.value, value)) /
      Math.max(1, width.value)
}
function onPointerMove(event: PointerEvent) {
  if (!dragging.value || event.pointerId !== pointerId) return
  assignWidth(startWidth + event.clientX - startX)
}
function stopDrag() {
  if (!dragging.value) return
  dragging.value = false
  pointerId = undefined
  if (ratio.value > 0) lastOpenRatio = ratio.value
  persist()
}
function onDown(event: PointerEvent) {
  if (stacked.value || event.button !== 0) return
  dragging.value = true
  pointerId = event.pointerId
  startX = event.clientX
  startWidth = leftWidth.value
  if (ratio.value > 0) lastOpenRatio = ratio.value
  ;(event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId)
  event.preventDefault()
}
function toggle() {
  if (!props.collapsible || dragging.value) return
  if (collapsed.value) ratio.value = lastOpenRatio
  else { lastOpenRatio = ratio.value; ratio.value = 0 }
  persist()
}
function reset() {
  ratio.value = props.defaultRatio
  if (ratio.value > 0) lastOpenRatio = ratio.value
  persist()
}
function onKey(event: KeyboardEvent) {
  if (stacked.value) return
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight')
    assignWidth(
      leftWidth.value +
        (event.key === 'ArrowLeft' ? -1 : 1) * Math.max(20, width.value * 0.05),
    )
  else if (event.key === 'Home')
    assignWidth(props.collapsible ? 0 : minimum.value)
  else if (event.key === 'End') assignWidth(maximum.value)
  else if (props.collapsible && (event.key === 'Enter' || event.key === ' '))
    toggle()
  else return
  event.preventDefault()
  if (ratio.value > 0) lastOpenRatio = ratio.value
  persist()
}
function sync() {
  width.value = container.value?.clientWidth ?? 0
  stacked.value = window.innerWidth < props.minViewportWidth
}
onMounted(() => {
  sync()
  window.addEventListener('pointermove', onPointerMove)
  window.addEventListener('pointerup', stopDrag)
  window.addEventListener('pointercancel', stopDrag)
  window.addEventListener('resize', sync)
  observer = new ResizeObserver(sync)
  if (container.value) observer.observe(container.value)
})
onBeforeUnmount(() => {
  window.removeEventListener('pointermove', onPointerMove)
  window.removeEventListener('pointerup', stopDrag)
  window.removeEventListener('pointercancel', stopDrag)
  window.removeEventListener('resize', sync)
  observer?.disconnect()
})
</script>

<template>
  <div
    ref="container"
    class="split-pane"
    :class="{
      'split-pane--stacked': stacked,
      'split-pane--collapsed': collapsed,
      'split-pane--dragging': dragging,
    }"
    :style="stacked ? undefined : { '--split-left': `${leftWidth}px` }"
  >
    <div
      :id="leftId"
      class="split-pane__left"
      :aria-hidden="collapsed || undefined"
      :inert="collapsed"
    >
      <slot name="left" />
    </div>
    <div
      class="split-pane__divider"
      role="separator"
      tabindex="0"
      aria-orientation="vertical"
      :aria-controls="leftId"
      :aria-label="$t('common.dragToResize')"
      :aria-valuenow="Math.round((leftWidth / Math.max(1, width)) * 100)"
      :aria-valuemin="0"
      :aria-valuemax="100"
      :title="$t('common.dragToResize')"
      @pointerdown="onDown"
      @lostpointercapture="stopDrag"
      @keydown="onKey"
      @dblclick="reset"
    >
      <button
        v-if="collapsible"
        type="button"
        class="split-toggle"
        :aria-label="$t(collapsed ? 'ide.showStatement' : 'ide.hideStatement')"
        :aria-expanded="!collapsed"
        :aria-controls="leftId"
        @pointerdown.stop
        @keydown.stop
        @click.stop="toggle"
      >
        {{ collapsed ? '›' : '‹' }}
      </button>
    </div>
    <div class="split-pane__right">
      <slot name="right" />
    </div>
  </div>
</template>

<style scoped>
.split-pane {
  display: flex;
  align-items: stretch;
  gap: 0;
  min-width: 0;
  min-height: 0;
}
.split-pane__left {
  flex: 0 0 var(--split-left);
  width: var(--split-left);
  min-width: 0;
  overflow: auto;
}
.split-pane__divider {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 12px;
  min-height: 48px;
  cursor: col-resize;
  touch-action: none;
}
.split-pane__divider::before {
  content: '';
  position: absolute;
  inset: 0 4px;
  border-radius: 3px;
  background: var(--border);
  transition: background 0.15s;
}
.split-pane__divider:hover::before,
.split-pane--dragging .split-pane__divider::before {
  background: var(--primary);
}
.split-pane__divider:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: -2px;
}
.split-toggle {
  position: relative;
  width: 12px;
  padding: 8px 0;
  border: 0;
  border-radius: 3px;
  color: var(--primary);
  background: var(--surface-muted);
  cursor: pointer;
  font-size: 18px;
  line-height: 24px;
}
.split-pane__right {
  flex: 1 1 0;
  min-width: 0;
  overflow: auto;
}
.split-pane--collapsed .split-pane__left {
  visibility: hidden;
}
.split-pane--dragging > .split-pane__left,
.split-pane--dragging > .split-pane__right {
  user-select: none;
  pointer-events: none;
}
.split-pane--stacked {
  flex-direction: column;
}
.split-pane--stacked .split-pane__left {
  width: 100%;
  flex: none;
  max-height: 320px;
}
.split-pane--stacked .split-pane__divider {
  display: none;
}
</style>
