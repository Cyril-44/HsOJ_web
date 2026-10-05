<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'

/**
 * 左右双栏 + 可拖拽竖向分隔条（col-resize）。
 * - 拖动改变左右占比，比例持久化到 localStorage（storageKey 必填）；
 * - 窄屏（<minViewportWidth，默认 900px）自动退化为上下堆叠；
 * - 插槽 left / right；minLeft/minRight 限定拖动边界（像素）。
 */
const props = withDefaults(
  defineProps<{
    storageKey: string
    minLeft?: number
    minRight?: number
    minViewportWidth?: number
  }>(),
  { minLeft: 200, minRight: 360, minViewportWidth: 900 },
)

const container = ref<HTMLDivElement>(),
  ratio = ref(loadRatio()),
  stacked = ref(false),
  dragging = ref(false)
let observer: ResizeObserver | undefined

function loadRatio(): number {
  const stored = Number(localStorage.getItem(props.storageKey))
  return Number.isFinite(stored) && stored >= 0.1 && stored <= 0.9 ? stored : 0.24
}

function onPointerMove(event: PointerEvent) {
  if (!dragging.value || !container.value) return
  const rect = container.value.getBoundingClientRect()
  const next = (event.clientX - rect.left) / rect.width
  const minRatio = props.minLeft / rect.width
  const maxRatio = 1 - props.minRight / rect.width
  ratio.value = Math.min(maxRatio, Math.max(minRatio, next))
}

function stopDrag() {
  if (!dragging.value) return
  dragging.value = false
  localStorage.setItem(props.storageKey, String(ratio.value))
}

function onDown(event: PointerEvent) {
  // 只响应分隔条上的主键按下；setPointerCapture 保证移出分隔条仍跟随。
  if (stacked.value || event.button !== 0) return
  dragging.value = true
  ;(event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId)
  event.preventDefault()
}

function syncStacked() {
  stacked.value = window.innerWidth < props.minViewportWidth
}

onMounted(() => {
  syncStacked()
  window.addEventListener('pointermove', onPointerMove)
  window.addEventListener('pointerup', stopDrag)
  window.addEventListener('resize', syncStacked)
  observer = new ResizeObserver(syncStacked)
  if (container.value) observer.observe(container.value)
})
onBeforeUnmount(() => {
  window.removeEventListener('pointermove', onPointerMove)
  window.removeEventListener('pointerup', stopDrag)
  window.removeEventListener('resize', syncStacked)
  observer?.disconnect()
})
</script>

<template>
  <div
    ref="container"
    class="split-pane"
    :class="{ 'split-pane--stacked': stacked }"
    :style="stacked ? undefined : { '--split-ratio': ratio }"
  >
    <div class="split-pane__left">
      <slot name="left" />
    </div>
    <div
      class="split-pane__divider"
      role="separator"
      aria-orientation="vertical"
      :title="$t?.('common.dragToResize') ?? ''"
      @pointerdown="onDown"
      @dblclick="ratio = 0.24"
    />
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
}

.split-pane__left {
  flex: 0 0 auto;
  width: calc(var(--split-ratio) * 100%);
  min-width: 0;
  overflow: auto;
}

.split-pane__divider {
  flex: 0 0 6px;
  align-self: stretch;
  min-height: 48px;
  margin: 0 3px;
  border-radius: 3px;
  background: var(--border, #d8e0eb);
  cursor: col-resize;
  touch-action: none;
  transition: background 0.15s;
}

.split-pane__divider:hover,
.split-pane__divider:active {
  background: var(--primary, #2563eb);
}

.split-pane__right {
  flex: 1 1 auto;
  min-width: 0;
  overflow: auto;
}

.split-pane--stacked {
  flex-direction: column;
}

.split-pane--stacked .split-pane__left {
  width: 100%;
  max-height: 320px;
}

.split-pane--stacked .split-pane__divider {
  display: none;
}
</style>
