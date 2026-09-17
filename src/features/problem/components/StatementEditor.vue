<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { StatementMode, StatementSection } from '../types'
import {
  activeDraft,
  convertToSections,
  moveItem,
  statementModes,
  switchMode,
  type LocaleDraft,
} from '../statement'
import MarkdownEditor from '../../../shared/components/MarkdownEditor.vue'
import StatementPdfEditor from './StatementPdfEditor.vue'
import StatementSample from './StatementSample.vue'
import StatementRenderer from './StatementRenderer.vue'
const model = defineModel<LocaleDraft>({ required: true })
const { t } = useI18n()
const current = computed(() => activeDraft(model.value))
const preview = ref(false)
const insertType = ref<StatementSection['type']>('markdown')
let dragged: { kind: 'sample' | 'section'; index: number } | undefined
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
    locale: model.value.locale,
    title: model.value.title,
    statementMode: 'custom',
    sections,
  }
  switchMode(model.value, 'custom')
}
function insert(index: number) {
  const section: StatementSection =
    insertType.value === 'pdf'
      ? { type: 'pdf', pdfFileId: '' }
      : insertType.value === 'sample'
        ? { type: 'sample', sample: { input: '', output: '' } }
        : { type: 'markdown', markdown: '' }
  ;(current.value.sections ??= []).splice(index, 0, section)
}
function start(event: DragEvent, kind: 'sample' | 'section', index: number) {
  dragged = { kind, index }
  event.dataTransfer?.setData('text/plain', String(index))
  if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move'
}
function drop(kind: 'sample' | 'section', index: number) {
  if (dragged?.kind === kind) {
    if (kind === 'sample')
      moveItem(current.value.samples ?? [], dragged.index, index)
    else moveItem(current.value.sections ?? [], dragged.index, index)
  }
  dragged = undefined
}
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
        <section
          v-for="(sample, index) in current.samples ?? []"
          :key="index"
          class="card ordered-item"
          @dragover.prevent
          @drop.prevent="drop('sample', index)"
        >
          <div class="inline-toolbar">
            <button
              type="button"
              draggable="true"
              :aria-label="$t('statement.drag')"
              @dragstart="start($event, 'sample', index)"
              @dragend="dragged = undefined"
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
        </section>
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
        <label>{{ $t('statement.insertType')
        }}<select v-model="insertType">
          <option value="markdown">Markdown</option>
          <option value="pdf">PDF</option>
          <option value="sample">{{ $t('statement.samples') }}</option>
        </select></label>
        <section
          v-for="(section, index) in current.sections ?? []"
          :key="index"
          class="card ordered-item"
          @dragover.prevent
          @drop.prevent="drop('section', index)"
        >
          <button
            type="button"
            @click="insert(index)"
          >
            {{ $t('statement.insertAbove') }}
          </button>
          <div class="inline-toolbar">
            <button
              type="button"
              draggable="true"
              :aria-label="$t('statement.drag')"
              @dragstart="start($event, 'section', index)"
              @dragend="dragged = undefined"
            >
              ↕ {{ index + 1 }} · {{ section.type }}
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
          </div>
          <label>{{ $t('statement.sectionTitle')
          }}<input
            v-model="section.title"
            maxlength="255"
          ></label>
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
          <button
            type="button"
            @click="insert(index + 1)"
          >
            {{ $t('statement.insertBelow') }}
          </button>
        </section>
      </template>
    </template>
  </div>
</template>
<style scoped>
.statement-editor,
.ordered-item {
  display: flex;
  flex-direction: column;
  gap: 1rem;
  min-width: 0;
}
.ordered-item {
  padding: 1rem;
}
button[draggable] {
  cursor: grab;
}
</style>
