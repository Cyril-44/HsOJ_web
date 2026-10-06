<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { StatementMode, StatementSection } from '../types'
import {
  activeDraft,
  convertToSections,
  moveItem,
  statementModes,
  switchMode,
  type BranchDraft,
} from '../statement'
import MarkdownEditor from '../../../shared/components/MarkdownEditor.vue'
import ConfirmDialog from '../../../shared/components/ConfirmDialog.vue'
import StatementPdfEditor from './StatementPdfEditor.vue'
import StatementSample from './StatementSample.vue'
import StatementRenderer from './StatementRenderer.vue'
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
function changeMode(event: Event) {
  switchMode(
    model.value,
    (event.target as HTMLSelectElement).value as StatementMode,
  )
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
 * 指针拖拽（替代 HTML5 drag&drop）：拖动中页面仍可滚动（滚轮/触控板不受阻，
 * 指针贴近视口上下缘时自动滚动）。拖动开始时板块收拢成一条窄的“拖影条”
 * （只显示标题，半透明毛玻璃，可透视看到后方板块），跟随指针移动；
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
  raf: number
}
const drag = ref<DragState | null>(null)
const draggingItem = computed(() => drag.value?.item ?? null)
function itemsOf(kind: 'sample' | 'section'): object[] {
  return (
    (kind === 'sample' ? current.value.samples : current.value.sections) ?? []
  )
}
function onDragMove(event: PointerEvent) {
  const state = drag.value
  if (!state || event.pointerId !== state.pointerId) return
  state.pointerY = event.clientY
  // 拖动中页面可滚：指针贴近视口上下缘时自动滚动。
  const margin = 64
  if (event.clientY < margin) window.scrollBy(0, -14)
  else if (event.clientY > window.innerHeight - margin)
    window.scrollBy(0, 14)
}
function dragFrame() {
  const state = drag.value
  if (!state) return
  // offsetTop 不含 transform：拿未变换的布局位置，避免 FLIP 动画干扰判定。
  const listTop = state.listEl.getBoundingClientRect().top
  const flowTop = listTop + state.el.offsetTop
  // 拖影条以指针为中线跟随（板块已收拢为窄条，中心对指针最自然）。
  const dy = state.pointerY - flowTop - state.el.offsetHeight / 2
  state.el.style.transform = `translateY(${dy}px)`
  const center = state.pointerY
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
  drag.value = null
}
function startDrag(event: PointerEvent, kind: 'sample' | 'section', index: number) {
  if (event.pointerType === 'mouse' && event.button !== 0) return
  const handle = event.currentTarget as HTMLElement
  const el = handle.closest('.ordered-item') as HTMLElement | null
  const listEl = el?.closest('.section-list') as HTMLElement | null
  if (!el || !listEl) return
  event.preventDefault()
  const state: DragState = {
    kind,
    item: itemsOf(kind)?.[index] ?? el,
    index,
    origin: index,
    el,
    listEl,
    pointerId: event.pointerId,
    pointerY: event.clientY,
    raf: 0,
  }
  drag.value = state
  el.style.transition = 'none'
  // 监听挂在 window：Vue 重排会移动板块节点，setPointerCapture 会随之失效。
  window.addEventListener('pointermove', onDragMove)
  window.addEventListener('pointerup', onDragUp)
  window.addEventListener('pointercancel', onDragCancel)
  state.raf = requestAnimationFrame(dragFrame)
}
onBeforeUnmount(() => releaseDrag(true))

</script>
<template>
  <div class="statement-editor stack">
    <label>{{ $t('statement.mode')
    }}<select
      :value="model.mode"
      @change="changeMode"
    >
      <option
        v-for="mode in statementModes"
        :key="mode"
        :value="mode"
      >
        {{ $t(`statement.modes.${mode}`) }}
      </option>
    </select></label>
    <div class="inline-toolbar">
      <button
        v-if="model.mode !== 'custom' && !model.drafts.custom"
        type="button"
        @click="convert"
      >
        {{ $t('statement.convert') }}
      </button>
      <button
        type="button"
        @click="preview = !preview"
      >
        {{ $t('statement.preview') }}
      </button>
    </div>
    <StatementRenderer
      v-if="preview"
      :content="{ ...current, statementMode: model.mode }"
    />
    <template v-else>
      <template v-if="model.mode === 'standard' || model.mode === 'markdown'">
        <label>{{ $t('problem.statement') }}</label><MarkdownEditor v-model="current.statement" />
      </template>
      <template v-if="model.mode === 'standard'">
        <label>{{ $t('problem.input') }}</label><MarkdownEditor
          v-model="current.inputSpec"
          height="220px"
        />
        <label>{{ $t('problem.output') }}</label><MarkdownEditor
          v-model="current.outputSpec"
          height="220px"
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
            :class="{ 'is-dragging': draggingItem === sample }"
          >
            <div class="drag-chip">
              ↕ {{ $t('statement.sampleNumber', { n: index + 1 }) }}
            </div>
            <div class="ordered-item-body">
              <div class="inline-toolbar">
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
                  @click="moveItem(current.samples!, index, index - 1)"
                >
                  ↑
                </button>
                <button
                  type="button"
                  :disabled="index === current.samples!.length - 1"
                  @click="moveItem(current.samples!, index, index + 1)"
                >
                  ↓
                </button>
                <button
                  type="button"
                  @click="current.samples!.splice(index, 1)"
                >
                  {{ $t('statement.remove') }}
                </button>
              </div>
              <StatementSample
                :sample="sample"
                editing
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
        <label>{{ $t('statement.constraints') }}</label><MarkdownEditor
          v-model="current.constraints"
          height="220px"
        />
      </template>
      <StatementPdfEditor
        v-else-if="model.mode === 'pdf'"
        v-model="current.pdfFileId"
      />
      <template v-else-if="model.mode === 'custom'">
        <div
          v-if="!(current.sections?.length)"
          class="empty-sections"
        >
          <button
            type="button"
            @click="insert(0, 'markdown')"
          >
            ＋ Markdown
          </button>
          <button
            type="button"
            @click="insert(0, 'pdf')"
          >
            ＋ PDF
          </button>
          <button
            type="button"
            @click="insert(0, 'sample')"
          >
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
            :class="{ 'is-dragging': draggingItem === section }"
          >
            <div class="drag-chip">
              ↕ {{ section.title?.trim() || typeLabel(section.type) }}
            </div>
            <div class="ordered-item-body">
              <!-- 板块头：标题输入（Subtask 同款底部横线）+ 全部操作同行，插入按钮靠最右 -->
              <div class="section-head">
                <input
                  v-model="section.title"
                  class="section-title-input"
                  :placeholder="typeLabel(section.type)"
                  maxlength="255"
                  :aria-label="$t('statement.sectionTitle')"
                >
                <div class="inline-toolbar">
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
                    @click="moveItem(current.sections!, index, index - 1)"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    :disabled="index === current.sections!.length - 1"
                    @click="moveItem(current.sections!, index, index + 1)"
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    :disabled="current.sections!.length <= 1"
                    @click="current.sections!.splice(index, 1)"
                  >
                    {{ $t('statement.remove') }}
                  </button>
                  <select
                    class="section-type"
                    :value="section.type"
                    :aria-label="$t('statement.sectionType')"
                    @change="requestTypeChange($event, section)"
                  >
                    <option value="markdown">
                      Markdown
                    </option>
                    <option value="pdf">
                      PDF
                    </option>
                    <option value="sample">
                      {{ $t('statement.samples') }}
                    </option>
                  </select>
                  <button
                    type="button"
                    class="section-insert"
                    @click="insert(index, section.type)"
                  >
                    {{ $t('statement.insertAbove') }}
                  </button>
                  <button
                    type="button"
                    class="section-insert"
                    @click="insert(index + 1, section.type)"
                  >
                    {{ $t('statement.insertBelow') }}
                  </button>
                </div>
              </div>
              <MarkdownEditor
                v-if="section.type === 'markdown'"
                v-model="section.markdown"
              />
              <StatementPdfEditor
                v-else-if="section.type === 'pdf'"
                v-model="section.pdfFileId"
              />
              <StatementSample
                v-else
                :sample="section.sample"
                editing
              />
            </div>
          </section>
        </TransitionGroup>
      </template>
    </template>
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
.drag-handle {
  cursor: grab;
  /* 指针拖拽：手柄上禁用浏览器原生触控滚动，滚动交给滚轮/自动滚动。 */
  touch-action: none;
}
.drag-handle:active {
  cursor: grabbing;
}
.is-reordering {
  cursor: grabbing;
  user-select: none;
}
.section-type {
  width: auto;
}
/* 板块头：与 Subtask 组头同款——标题输入只带底部横线，操作按钮同行右侧。 */
.section-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}
.section-title-input {
  flex: 1 1 160px;
  min-width: 140px;
  border: none;
  border-bottom: 2px solid var(--border);
  border-radius: 0;
  background: transparent;
  padding: 2px 4px;
  font-size: 14px;
  font-weight: 700;
}
.section-title-input:focus {
  outline: none;
  border-bottom-color: var(--primary, #2563eb);
}
.section-insert {
  margin-left: auto;
}
.empty-sections {
  display: flex;
  flex-wrap: wrap;
  gap: 0.6rem;
}
/* 拖动期间：列表内所有板块统一收拢为窄条（仅标题，约原条高 4 倍），
 * 整表紧凑化，重排一目了然；被拖的那条再叠加透视毛玻璃效果。 */
.drag-chip {
  display: none;
}
.is-reordering .ordered-item {
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 0;
  min-height: 140px;
  padding: 10px 16px;
}
.is-reordering .drag-chip {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-width: 0;
  font-size: 1.3rem;
  font-weight: 700;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.is-reordering .ordered-item-body {
  display: none;
}
/* 被拖的窄条：半透明毛玻璃透视，被排斥滑动的板块从它底下透出来。 */
.is-dragging {
  position: relative;
  z-index: 6;
  border-color: var(--primary);
  box-shadow: 0 14px 34px rgba(0, 0, 0, 0.22);
  background: color-mix(in srgb, var(--surface, #fff) 42%, transparent);
  backdrop-filter: blur(5px);
  -webkit-backdrop-filter: blur(5px);
  user-select: none;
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
