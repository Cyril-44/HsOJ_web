<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { NPopconfirm } from 'naive-ui'
import type { StatementSection } from '../types'
import {
  activeDraft,
  applyStatementPreset,
  convertToSections,
  moveItem,
  statementPresets,
  switchMode,
  type BranchDraft,
  type StatementPreset,
} from '../statement'
import MarkdownEditor from '../../../shared/components/MarkdownEditor.vue'
import ConfirmDialog from '../../../shared/components/ConfirmDialog.vue'
import StatementPdfEditor from './StatementPdfEditor.vue'
import StatementSample from './StatementSample.vue'
import StatementRenderer from './StatementRenderer.vue'
import type { AttachmentScope } from '../../../shared/files/attachment-scope'
const props = defineProps<{ slug?: string }>()
const attachmentScope = computed<AttachmentScope | undefined>(() =>
  props.slug ? { slug: props.slug, editor: true } : undefined,
)
const model = defineModel<BranchDraft>({ required: true })
const { t } = useI18n()
const current = computed(() => activeDraft(model.value))
const preview = ref(false)
type SectionKind = StatementSection['type']
/**
 * 板块对象 → 稳定渲染键：重排走 FLIP 位移动画；
 * 改类型整体替换对象，呈现旧块离场、新块入场的“积木”换装效果。
 */
const itemKeys = new WeakMap<object, number>()
let nextItemKey = 0
function keyOf(item: object) {
  let key = itemKeys.get(item)
  if (key === undefined) {
    key = ++nextItemKey
    itemKeys.set(item, key)
  }
  return key
}
function blankSection(type: SectionKind): StatementSection {
  if (type === 'pdf') return { type, pdfFileId: '' }
  if (type === 'sample') return { type, sample: { input: '', output: '' } }
  return { type, markdown: '' }
}
const presetDialog = ref<InstanceType<typeof ConfirmDialog> | null>(null)
const pendingPreset = ref<StatementPreset | null>(null)
function requestPreset(event: Event) {
  const select = event.target as HTMLSelectElement
  const preset = select.value as StatementPreset
  select.value = ''
  if (!statementPresets.includes(preset)) return
  pendingPreset.value = preset
  presetDialog.value?.show()
}
function confirmPreset() {
  if (!pendingPreset.value) return
  releaseDrag()
  clearMoveHighlight()
  applyStatementPreset(model.value, pendingPreset.value)
  pendingPreset.value = null
  preview.value = false
}
function convert() {
  // Explicit conversion is offered only before a custom draft exists.
  const sections = convertToSections(
    { ...current.value, statementMode: model.value.mode },
    {
      statement: t('problem.statement'),
      input: t('problem.input'),
      output: t('problem.output'),
      constraints: t('statement.constraints'),
    },
  )
  model.value.drafts.custom = {
    branch: model.value.branch,
    language: model.value.language,
    title: model.value.title,
    statementMode: 'custom',
    sections,
  }
  switchMode(model.value, 'custom')
}
/** 上/下插入不设全局类型：新块继承被点击板块自己的类型。 */
function insert(index: number, type: SectionKind) {
  ;(current.value.sections ??= []).splice(index, 0, blankSection(type))
}
function sectionHasContent(section: StatementSection) {
  if (section.type === 'markdown') return Boolean(section.markdown?.trim())
  if (section.type === 'pdf') return Boolean(section.pdfFileId.trim())
  return Boolean(
    section.sample.input.trim() ||
    section.sample.output.trim() ||
    section.sample.explanation?.trim(),
  )
}
function typeLabel(type: SectionKind) {
  if (type === 'sample') return t('statement.samples')
  return type === 'pdf' ? 'PDF' : 'Markdown'
}
/**
 * 类型切换：内容非空先弹确认（数据会丢失）；替换保留标题、内容按新类型重置。
 * 取消时把 select 拨回原值（:value 未变化不会触发重渲，需要手动复位）。
 */
const typeDialog = ref<InstanceType<typeof ConfirmDialog> | null>(null)
const pendingType = ref<{
  section: StatementSection
  to: SectionKind
  select: HTMLSelectElement
} | null>(null)
const pendingTypeLabel = computed(() =>
  pendingType.value ? typeLabel(pendingType.value.to) : '',
)
function requestTypeChange(event: Event, section: StatementSection) {
  const select = event.target as HTMLSelectElement
  const to = select.value as SectionKind
  if (to === section.type) return
  if (sectionHasContent(section)) {
    pendingType.value = { section, to, select }
    typeDialog.value?.show()
    return
  }
  applyTypeChange(section, to)
}
function applyTypeChange(section: StatementSection, to: SectionKind) {
  const sections = current.value.sections
  if (!sections) return
  const index = sections.indexOf(section)
  if (index < 0) return
  const next = blankSection(to)
  if (section.title?.trim()) next.title = section.title
  sections[index] = next
}
function confirmTypeChange() {
  if (pendingType.value)
    applyTypeChange(pendingType.value.section, pendingType.value.to)
  pendingType.value = null
}
function cancelTypeChange() {
  if (pendingType.value)
    pendingType.value.select.value = pendingType.value.section.type
  pendingType.value = null
}
/**
 * 拖拽保留手柄上的抓取位置，滚轮/触控板只滚动页面；板块内部暂时不可交互。
 * 拖动板块保持原有大小、边框高亮，内容清晰，经过的背景由 backdrop-filter 虚化；
 * 指针越过相邻板块中点时立即重排数组，其余板块经 FLIP 弹簧动画被“排斥”滑开。
 */
type DragState = {
  kind: 'sample' | 'section'
  item: object
  index: number
  origin: number
  el: HTMLElement
  listEl: HTMLElement
  pointerId: number
  pointerY: number
  grabOffsetY: number
  raf: number
}
const drag = ref<DragState | null>(null)
const draggingItem = computed(() => drag.value?.item ?? null)
const movingItem = ref<object | null>(null)
let moveTimer: ReturnType<typeof setTimeout> | undefined
let moveScrollFrame = 0
function clearMoveHighlight() {
  clearTimeout(moveTimer)
  cancelAnimationFrame(moveScrollFrame)
  movingItem.value = null
}
function itemsOf(kind: 'sample' | 'section'): object[] {
  return (
    (kind === 'sample' ? current.value.samples : current.value.sections) ?? []
  )
}
function removeBlock(kind: 'sample' | 'section', item: object) {
  const items = itemsOf(kind)
  if (kind === 'section' && items.length <= 1) return
  const index = items.indexOf(item)
  if (index < 0) return
  releaseDrag()
  clearMoveHighlight()
  items.splice(index, 1)
}
async function moveBlock(
  kind: 'sample' | 'section',
  index: number,
  delta: -1 | 1,
  event: MouseEvent,
) {
  const items = itemsOf(kind)
  const target = index + delta
  if (index < 0 || target < 0 || target >= items.length) return
  const button = event.currentTarget as HTMLElement
  const anchorY = button.getBoundingClientRect().top
  const item = items[index]
  clearMoveHighlight()
  movingItem.value = item
  moveItem(items, index, target)
  moveTimer = setTimeout(clearMoveHighlight, 550)
  await nextTick()
  if (movingItem.value !== item) return
  const reducedMotion = window.matchMedia(
    '(prefers-reduced-motion: reduce)',
  ).matches
  function followBlock() {
    if (movingItem.value !== item || !button.isConnected) return
    // 按板块的实际动画位置同步滚动，让操作按钮保持在点击时的视口位置。
    window.scrollBy({
      top: button.getBoundingClientRect().top - anchorY,
      behavior: 'instant',
    })
    if (!reducedMotion) moveScrollFrame = requestAnimationFrame(followBlock)
  }
  followBlock()
}
function onDragMove(event: PointerEvent) {
  const state = drag.value
  if (!state || event.pointerId !== state.pointerId) return
  state.pointerY = event.clientY
  // 拖动中页面可滚：指针贴近视口上下缘时自动滚动。
  const margin = 64
  if (event.clientY < margin) window.scrollBy(0, -14)
  else if (event.clientY > window.innerHeight - margin) window.scrollBy(0, 14)
}
function onDragWheel(event: WheelEvent) {
  if (!drag.value || event.ctrlKey) return
  // 捕获滚轮，避免滚动透过拖动板块落到下面的 Markdown 编辑器。
  event.preventDefault()
  const unit =
    event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? window.innerHeight : 1
  window.scrollBy(event.deltaX * unit, event.deltaY * unit)
}
function dragFrame() {
  const state = drag.value
  if (!state) return
  // offsetTop 不含 transform：拿未变换的布局位置，避免 FLIP 动画干扰判定。
  const listTop = state.listEl.getBoundingClientRect().top
  const flowTop = listTop + state.el.offsetTop
  // 保留按下手柄时的偏移，重排或页面滚动后抓取点仍在指针下方。
  const dy = state.pointerY - flowTop - state.grabOffsetY
  state.el.style.transform = `translateY(${dy}px)`
  const center = state.pointerY - state.grabOffsetY + state.el.offsetHeight / 2
  let target = 0
  for (const item of state.listEl.querySelectorAll(':scope > .ordered-item')) {
    if (item === state.el) continue
    const node = item as HTMLElement
    if (center > listTop + node.offsetTop + node.offsetHeight / 2) target++
  }
  const items = itemsOf(state.kind)
  if (items && target !== state.index) {
    moveItem(items, state.index, target)
    state.index = target
  }
  state.raf = requestAnimationFrame(dragFrame)
}
function onDragUp() {
  releaseDrag(false)
}
function onDragCancel() {
  releaseDrag(true)
}
function releaseDrag(cancel = false) {
  const state = drag.value
  if (!state) return
  cancelAnimationFrame(state.raf)
  const items = itemsOf(state.kind)
  if (cancel && items && state.index !== state.origin)
    moveItem(items, state.index, state.origin)
  state.el.style.transform = ''
  state.el.style.transition = ''
  window.removeEventListener('pointermove', onDragMove)
  window.removeEventListener('pointerup', onDragUp)
  window.removeEventListener('pointercancel', onDragCancel)
  window.removeEventListener('wheel', onDragWheel, true)
  drag.value = null
}
function startDrag(
  event: PointerEvent,
  kind: 'sample' | 'section',
  index: number,
) {
  if (event.pointerType === 'mouse' && event.button !== 0) return
  const handle = event.currentTarget as HTMLElement
  const el = handle.closest('.ordered-item') as HTMLElement | null
  const listEl = el?.closest('.section-list') as HTMLElement | null
  if (!el || !listEl) return
  event.preventDefault()
  clearMoveHighlight()
  const state: DragState = {
    kind,
    item: itemsOf(kind)?.[index] ?? el,
    index,
    origin: index,
    el,
    listEl,
    pointerId: event.pointerId,
    pointerY: event.clientY,
    grabOffsetY: event.clientY - el.getBoundingClientRect().top,
    raf: 0,
  }
  drag.value = state
  el.style.transition = 'none'
  // 监听挂在 window：Vue 重排会移动板块节点，setPointerCapture 会随之失效。
  window.addEventListener('pointermove', onDragMove)
  window.addEventListener('pointerup', onDragUp)
  window.addEventListener('pointercancel', onDragCancel)
  window.addEventListener('wheel', onDragWheel, {
    capture: true,
    passive: false,
  })
  state.raf = requestAnimationFrame(dragFrame)
}
onBeforeUnmount(() => {
  releaseDrag(true)
  clearMoveHighlight()
})
</script>
<template>
  <div class="statement-editor stack">
    <div class="statement-toolbar">
      <slot name="branch-language" />
      <button
        v-if="model.mode !== 'custom' && !model.drafts.custom"
        type="button"
        @click="convert"
      >
        {{ $t('statement.convert') }}
      </button>
      <button type="button" @click="preview = !preview">
        {{ $t('statement.preview') }}
      </button>
      <div class="branch-controls">
        <select
          class="preset-picker"
          value=""
          :aria-label="$t('statement.selectPreset')"
          @change="requestPreset"
        >
          <option value="" disabled>{{ $t('statement.selectPreset') }}</option>
          <option
            v-for="preset in statementPresets"
            :key="preset"
            :value="preset"
          >
            {{ $t(`statement.modes.${preset}`) }}
          </option>
        </select>
        <slot name="branch-actions" />
      </div>
    </div>
    <StatementRenderer
      v-if="preview"
      :content="{ ...current, statementMode: model.mode }"
      :attachment-scope="attachmentScope"
    />
    <template v-else>
      <template v-if="model.mode === 'standard' || model.mode === 'markdown'">
        <label>{{ $t('problem.statement') }}</label
        ><MarkdownEditor
          v-model="current.statement"
          :attachment-scope="attachmentScope"
        />
      </template>
      <template v-if="model.mode === 'standard'">
        <label>{{ $t('problem.input') }}</label
        ><MarkdownEditor
          v-model="current.inputSpec"
          height="220px"
          :attachment-scope="attachmentScope"
        />
        <label>{{ $t('problem.output') }}</label
        ><MarkdownEditor
          v-model="current.outputSpec"
          height="220px"
          :attachment-scope="attachmentScope"
        />
        <h3>{{ $t('statement.samples') }}</h3>
        <p class="muted">
          {{ $t('statement.samplesNote') }}
        </p>
        <TransitionGroup
          name="block"
          tag="div"
          class="section-list"
          :class="{ 'is-reordering': !!drag }"
        >
          <section
            v-for="(sample, index) in current.samples ?? []"
            :key="keyOf(sample)"
            class="card ordered-item"
            :class="{
              'is-dragging': draggingItem === sample,
              'is-moving': movingItem === sample,
            }"
            :inert="draggingItem === sample"
          >
            <div class="ordered-item-body">
              <div class="section-actions">
                <button
                  type="button"
                  class="drag-handle"
                  :aria-label="$t('statement.drag')"
                  @pointerdown="startDrag($event, 'sample', index)"
                >
                  ↕ {{ $t('statement.sampleNumber', { n: index + 1 }) }}
                </button>
                <button
                  type="button"
                  :disabled="index === 0"
                  @click="moveBlock('sample', index, -1, $event)"
                >
                  ↑
                </button>
                <button
                  type="button"
                  :disabled="index === current.samples!.length - 1"
                  @click="moveBlock('sample', index, 1, $event)"
                >
                  ↓
                </button>
                <NPopconfirm
                  placement="bottom"
                  internal-trap-focus
                  :positive-text="$t('statement.confirmRemove')"
                  :negative-text="$t('common.cancel')"
                  :positive-button-props="{ type: 'error', size: 'small' }"
                  :negative-button-props="{ size: 'small' }"
                  @positive-click="removeBlock('sample', sample)"
                >
                  <template #trigger>
                    <button type="button">{{ $t('statement.remove') }}</button>
                  </template>
                  {{ $t('statement.removeConfirm') }}
                </NPopconfirm>
              </div>
              <StatementSample
                :sample="sample"
                editing
                :attachment-scope="attachmentScope"
              />
            </div>
          </section>
        </TransitionGroup>
        <button
          type="button"
          @click="(current.samples ??= []).push({ input: '', output: '' })"
        >
          {{ $t('statement.addSample') }}
        </button>
        <label>{{ $t('statement.constraints') }}</label
        ><MarkdownEditor
          v-model="current.constraints"
          height="220px"
          :attachment-scope="attachmentScope"
        />
      </template>
      <StatementPdfEditor
        v-else-if="model.mode === 'pdf'"
        v-model="current.pdfFileId"
        :attachment-scope="attachmentScope"
      />
      <template v-else-if="model.mode === 'custom'">
        <div v-if="!current.sections?.length" class="empty-sections">
          <button type="button" @click="insert(0, 'markdown')">
            ＋ Markdown
          </button>
          <button type="button" @click="insert(0, 'pdf')">＋ PDF</button>
          <button type="button" @click="insert(0, 'sample')">
            ＋ {{ $t('statement.samples') }}
          </button>
        </div>
        <TransitionGroup
          name="block"
          tag="div"
          class="section-list"
          :class="{ 'is-reordering': !!drag }"
        >
          <section
            v-for="(section, index) in current.sections ?? []"
            :key="keyOf(section)"
            class="card ordered-item"
            :class="{
              'is-dragging': draggingItem === section,
              'is-moving': movingItem === section,
            }"
            :inert="draggingItem === section"
          >
            <div class="ordered-item-body">
              <!-- 标题与连续操作栏；窄屏允许操作栏换行。 -->
              <div class="section-head">
                <input
                  v-model="section.title"
                  class="section-title-input"
                  :placeholder="typeLabel(section.type)"
                  maxlength="255"
                  :aria-label="$t('statement.sectionTitle')"
                />
                <div class="section-actions">
                  <button
                    type="button"
                    class="drag-handle"
                    :aria-label="$t('statement.drag')"
                    @pointerdown="startDrag($event, 'section', index)"
                  >
                    ↕ {{ index + 1 }}
                  </button>
                  <button
                    type="button"
                    :disabled="index === 0"
                    @click="moveBlock('section', index, -1, $event)"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    :disabled="index === current.sections!.length - 1"
                    @click="moveBlock('section', index, 1, $event)"
                  >
                    ↓
                  </button>
                  <NPopconfirm
                    placement="bottom"
                    internal-trap-focus
                    :disabled="current.sections!.length <= 1"
                    :positive-text="$t('statement.confirmRemove')"
                    :negative-text="$t('common.cancel')"
                    :positive-button-props="{ type: 'error', size: 'small' }"
                    :negative-button-props="{ size: 'small' }"
                    @positive-click="removeBlock('section', section)"
                  >
                    <template #trigger>
                      <button
                        type="button"
                        :disabled="current.sections!.length <= 1"
                      >
                        {{ $t('statement.remove') }}
                      </button>
                    </template>
                    {{ $t('statement.removeConfirm') }}
                  </NPopconfirm>
                  <select
                    class="section-type"
                    :value="section.type"
                    :aria-label="$t('statement.sectionType')"
                    @change="requestTypeChange($event, section)"
                  >
                    <option value="markdown">Markdown</option>
                    <option value="pdf">PDF</option>
                    <option value="sample">
                      {{ $t('statement.samples') }}
                    </option>
                  </select>
                  <button type="button" @click="insert(index, section.type)">
                    {{ $t('statement.insertAbove') }}
                  </button>
                  <button
                    type="button"
                    @click="insert(index + 1, section.type)"
                  >
                    {{ $t('statement.insertBelow') }}
                  </button>
                </div>
              </div>
              <MarkdownEditor
                v-if="section.type === 'markdown'"
                v-model="section.markdown"
                :attachment-scope="attachmentScope"
              />
              <StatementPdfEditor
                v-else-if="section.type === 'pdf'"
                v-model="section.pdfFileId"
                :attachment-scope="attachmentScope"
              />
              <StatementSample
                v-else
                :sample="section.sample"
                editing
                :attachment-scope="attachmentScope"
              />
            </div>
          </section>
        </TransitionGroup>
      </template>
    </template>
    <ConfirmDialog
      ref="presetDialog"
      :title="$t('statement.presetTitle')"
      :message="
        $t('statement.presetConfirm', {
          template: pendingPreset ? $t(`statement.modes.${pendingPreset}`) : '',
        })
      "
      :confirm-label="$t('statement.applyPreset')"
      danger
      @confirm="confirmPreset"
      @cancel="pendingPreset = null"
    />
    <ConfirmDialog
      ref="typeDialog"
      :title="$t('statement.changeTypeTitle')"
      :message="$t('statement.changeTypeConfirm', { type: pendingTypeLabel })"
      danger
      @confirm="confirmTypeChange"
      @cancel="cancelTypeChange"
    />
  </div>
</template>
<style scoped>
.statement-editor,
.ordered-item-body {
  display: flex;
  flex-direction: column;
  gap: 1rem;
  min-width: 0;
}
.ordered-item {
  padding: 1rem;
  transition:
    border-color 0.25s ease,
    box-shadow 0.25s ease;
}
.statement-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}
.branch-controls {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-inline-start: auto;
}
.preset-picker {
  width: auto;
}
.section-list {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 1rem;
  min-width: 0;
}
.section-list:empty {
  display: none;
}
.section-actions .drag-handle {
  cursor: grab;
  /* 指针拖拽：手柄上禁用浏览器原生触控滚动，滚动交给滚轮/自动滚动。 */
  touch-action: none;
}
.section-actions .drag-handle:active {
  cursor: grabbing;
}
.is-reordering {
  cursor: grabbing;
  user-select: none;
}
.section-type {
  width: auto;
}
.section-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}
.section-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: stretch;
  gap: 0;
  max-width: 100%;
  border: 1px solid color-mix(in srgb, var(--primary) 35%, transparent);
  border-radius: 4px;
  background: var(--primary-soft);
}
.section-actions > :is(button, select) {
  flex: 0 0 auto;
  min-height: 30px;
  margin: 0;
  padding: 5px 9px;
  border: none;
  border-inline-end: 1px solid
    color-mix(in srgb, var(--primary) 25%, transparent);
  border-radius: 0;
  background: transparent;
  color: var(--primary);
  box-shadow: none;
  font-size: 0.8125rem;
  line-height: 20px;
  white-space: nowrap;
  cursor: pointer;
}
.section-actions > :last-child {
  border-inline-end: none;
}
.section-actions > :is(button, select):hover:not(:disabled) {
  background: color-mix(in srgb, var(--primary) 15%, transparent);
}
.section-actions > :is(button, select):focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: -2px;
}
.section-actions > :disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.section-type option {
  color: var(--text);
  background: var(--surface);
}
.statement-toolbar > button,
.statement-editor > button,
.empty-sections > button {
  padding: 6px 12px;
  border: 1px solid color-mix(in srgb, var(--primary) 35%, transparent);
  border-radius: 4px;
  color: var(--primary);
  background: var(--primary-soft);
  font-size: 0.875rem;
  cursor: pointer;
}
.statement-toolbar > button:hover,
.statement-editor > button:hover,
.empty-sections > button:hover {
  background: color-mix(in srgb, var(--primary) 22%, var(--surface));
}
.section-title-input {
  flex: 1 1 160px;
  min-width: 140px;
  border: none;
  border-bottom: 2px solid var(--border);
  border-radius: 0;
  background: transparent;
  padding: 2px 4px;
  font-size: 1.125rem;
  font-weight: 700;
}
.section-title-input:focus {
  outline: none;
  border-bottom-color: var(--primary, #2563eb);
}
.empty-sections {
  display: flex;
  flex-wrap: wrap;
  gap: 0.6rem;
}
/* 毛玻璃作用于经过的背景，板块文字和编辑器本身保持清晰。 */
.is-dragging,
.is-moving {
  position: relative;
  z-index: 6;
  border-color: var(--primary);
  outline: 2px solid
    color-mix(in srgb, var(--primary, #2563eb) 65%, transparent);
  outline-offset: -2px;
  box-shadow: 0 14px 34px rgba(0, 0, 0, 0.22);
  background: color-mix(in srgb, var(--surface) 78%, transparent);
  backdrop-filter: blur(8px);
  user-select: none;
}
.is-dragging :deep(.md-editor),
.is-moving :deep(.md-editor) {
  --md-bk-color: transparent;
  --md-bk-color-outstand: transparent;
}
.is-dragging {
  pointer-events: none;
}
/* 板块进出场/重排：过冲弹性曲线（cubic-bezier > 1），给出灵动的“积木”手感。 */
.block-enter-active {
  transition:
    transform 0.45s cubic-bezier(0.34, 1.56, 0.64, 1),
    opacity 0.28s ease-out;
}
.block-enter-from {
  opacity: 0;
  transform: translateY(22px) scale(0.95);
}
.block-leave-active {
  transition:
    transform 0.3s cubic-bezier(0.55, -0.35, 0.7, 0.1),
    opacity 0.22s ease-in;
  position: absolute;
  left: 0;
  right: 0;
  z-index: 0;
}
.block-leave-to {
  opacity: 0;
  transform: translateY(-14px) scale(0.96);
}
.block-move {
  transition: transform 0.5s cubic-bezier(0.22, 1.36, 0.32, 1);
}
@media (prefers-reduced-motion: reduce) {
  .block-enter-active,
  .block-leave-active,
  .block-move {
    transition: none;
  }
}
</style>
