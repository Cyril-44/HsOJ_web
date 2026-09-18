<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
const { t } = useI18n()
import type { TestdataDocument } from '../testdata-workspace'
import type { DraftGroup, DraftCase } from '../testdata-draft'
import {
  createDraftCase,
  createDraftGroup,
  countCases,
} from '../testdata-draft'
import type { TestCaseType } from '../types'
import { fileApi, binaryContent } from '../../file/api'
import { getApiErrorMessage } from '../../../shared/api/http'
import { notify } from '../../../shared/notifications/notifications'
import TestdataAssetEditor from './TestdataAssetEditor.vue'
const model = defineModel<TestdataDocument>({ required: true })
const props = defineProps<{ slug: string }>()
const emit = defineEmits<{ busy: [value: boolean] }>()
let uploadCount = 0
const dialog = ref<HTMLDialogElement>(),
  selected = ref<DraftCase>(),
  uploading = ref(false)
const types: TestCaseType[] = [
  'traditional',
  'interactive',
  'communication',
  'output_only',
]
const total = computed(() => countCases(model.value.groups))
let pendingGroup: DraftGroup | undefined
function toggleSubtasks() {
  if (!model.value.subtaskMode)
    model.value.groups = [
      createDraftGroup({
        name: 'default',
        cases: model.value.groups.flatMap((g) => g.cases),
      }),
    ]
}
function addGroup() {
  model.value.groups.push(
    createDraftGroup({
      name: `Subtask ${model.value.groups.length + 1}`,
      scoringType: 'group_min',
    }),
  )
}
async function open(item: DraftCase) {
  selected.value = item
  await nextTick()
  dialog.value?.showModal()
}
function addCase(group: DraftGroup) {
  const item = createDraftCase({
    type: model.value.typeCode,
    input: { text: '' },
    expectedOutput: { text: '' },
  })
  pendingGroup = group
  void open(item)
}
function close() {
  if (uploading.value) return
  const item = selected.value
  if (
    pendingGroup &&
    item &&
    [item.input, item.expectedOutput].some(
      (asset) => asset?.fileId || (asset?.text?.length ?? 0) > 0,
    )
  )
    pendingGroup.cases.push(item)
  pendingGroup = undefined
  selected.value = undefined
  dialog.value?.close()
}
function busy(value: boolean) {
  uploadCount = Math.max(0, uploadCount + (value ? 1 : -1))
  uploading.value = uploadCount > 0
  emit('busy', uploading.value)
}
function deleteCase() {
  pendingGroup = undefined
  for (const group of model.value.groups)
    group.cases = group.cases.filter((item) => item.key !== selected.value?.key)
  close()
}
watch(
  () => model.value,
  () => {
    pendingGroup = undefined
    selected.value = undefined
    dialog.value?.close()
  },
)
async function importFiles(event: Event, group: DraftGroup) {
  const input = event.target as HTMLInputElement,
    files = Array.from(input.files ?? [])
  if (!files.length) return
  busy(true)
  try {
    const inputs = files
      .filter((f) => /\.in$/i.test(f.name))
      .sort((a, b) =>
        a.name.localeCompare(b.name, undefined, { numeric: true }),
      )
    if (!inputs.length) throw new Error(t('testdataWorkspace.selectPairs'))
    for (const source of inputs) {
      const base = source.name.slice(0, -3).toLowerCase()
      const answer = files.find((f) =>
        [base + '.out', base + '.ans'].includes(f.name.toLowerCase()),
      )
      if (!answer)
        throw new Error(
          t('testdataWorkspace.missingOutput', { name: source.name }),
        )
    }
    for (const source of inputs) {
      const base = source.name.slice(0, -3).toLowerCase()
      const answer = files.find((f) =>
        [base + '.out', base + '.ans'].includes(f.name.toLowerCase()),
      )!
      const upload = async (file: File) => ({
        fileId: (
          await fileApi.upload({
            category: 'testdata',
            problemSlug: props.slug,
            contentType: 'text/plain',
            ...(await binaryContent(file)),
          })
        ).id,
      })
      const item = createDraftCase({
        type: model.value.typeCode,
        input: await upload(source),
        expectedOutput: await upload(answer),
      })
      group.cases.push(item)
    }
  } catch (error) {
    notify(getApiErrorMessage(error), 'error')
  } finally {
    input.value = ''
    busy(false)
  }
}
</script>
<template>
  <div class="workspace-editor">
    <div class="inline-toolbar">
      <label>{{ $t('testdata.type')
      }}<select v-model="model.typeCode">
        <option
          v-for="type in types"
          :key="type"
          :value="type"
        >
          {{ $t(`testdataWorkspace.types.${type}`) }}
        </option>
      </select></label>
      <label class="checkbox-label"><input
        v-model="model.subtaskMode"
        type="checkbox"
        @change="toggleSubtasks"
      >{{ $t('testdataWorkspace.subtasks') }}</label>
      <span class="muted">{{
        $t('testdataWorkspace.count', { n: total })
      }}</span>
    </div>
    <div
      v-for="(group, index) in model.groups"
      :key="group.key"
      class="card group-card"
    >
      <div
        v-if="model.subtaskMode"
        class="inline-toolbar"
      >
        <input
          v-model="group.name"
          :aria-label="$t('testdata.name')"
        >
        <label>{{ $t('testdataWorkspace.score')
        }}<input
          v-model.number="group.scoreWeight"
          type="number"
          min="0"
        ></label>
        <select
          v-model="group.scoringType"
          :aria-label="$t('testdataWorkspace.scoring')"
        >
          <option value="group_min">
            {{ $t('testdataWorkspace.allOrNothing') }}
          </option>
          <option value="sum">
            {{ $t('testdataWorkspace.sum') }}
          </option>
        </select>
        <button
          type="button"
          :disabled="model.groups.length <= 1"
          @click="model.groups.splice(index, 1)"
        >
          {{ $t('statement.remove') }}
        </button>
      </div>
      <div class="case-grid">
        <button
          v-for="(item, caseIndex) in group.cases"
          :key="item.key"
          type="button"
          class="case-tile"
          @click="open(item)"
        >
          <strong>#{{ caseIndex + 1 }}</strong><span>{{ $t('testdataWorkspace.openCase') }}</span>
        </button>
        <button
          type="button"
          class="case-tile"
          @click="addCase(group)"
        >
          + {{ $t('testdata.addCase') }}
        </button>
      </div>
      <label class="import-files">{{ $t('testdataWorkspace.importPairs')
      }}<input
        type="file"
        multiple
        accept=".in,.out,.ans"
        :disabled="uploading"
        @change="importFiles($event, group)"
      ></label>
    </div>
    <button
      v-if="model.subtaskMode"
      type="button"
      @click="addGroup"
    >
      + Subtask
    </button>
    <dialog
      ref="dialog"
      class="case-dialog"
      @cancel.prevent="close"
      @click="$event.target === dialog && close()"
    >
      <div
        v-if="selected"
        class="case-window"
      >
        <div class="inline-toolbar">
          <h2>{{ $t('testdataWorkspace.caseDetails') }}</h2>
          <button
            type="button"
            :disabled="uploading"
            @click="close"
          >
            {{ $t('testdataWorkspace.close') }}
          </button>
        </div>
        <label>{{ $t('testdata.weight')
        }}<input
          v-model.number="selected.weight"
          type="number"
          min="0"
          step="any"
        ></label>
        <div class="asset-grid">
          <TestdataAssetEditor
            :key="selected.key + 'input'"
            v-model="selected.input"
            :slug="slug"
            :label="$t('testdata.caseInput')"
            @busy="busy"
          />
          <TestdataAssetEditor
            :key="selected.key + 'output'"
            v-model="selected.expectedOutput"
            :slug="slug"
            :label="$t('testdata.caseOutput')"
            @busy="busy"
          />
        </div>
        <button
          type="button"
          class="danger"
          :disabled="uploading"
          @click="deleteCase"
        >
          {{ $t('testdataWorkspace.deleteCase') }}
        </button>
      </div>
    </dialog>
  </div>
</template>
<style scoped>
.workspace-editor,
.group-card,
.case-window {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.workspace-editor > .inline-toolbar {
  justify-content: flex-start;
  align-items: center;
}
.group-card {
  padding: 16px;
}
.case-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(110px, 1fr));
  gap: 10px;
}
.case-tile {
  background: var(--surface);
  color: var(--text);
  border: 1px solid var(--border);
  border-radius: 4px;
  cursor: pointer;
  transition: background 120ms ease;

  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
  padding: 14px;
}
.case-tile:hover {
  background: color-mix(in srgb, var(--text) 5%, var(--surface));
}
.case-tile span {
  font-size: 12px;
  opacity: 0.7;
}
.case-dialog {
  width: min(1000px, 94vw);
  max-height: 90vh;
  overflow: auto;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface, #fff);
  color: var(--text, #222);
  padding: 24px;
}
.case-dialog::backdrop {
  background: #0007;
}
.asset-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 20px;
}
.import-files {
  font-size: 13px;
}
@media (max-width: 650px) {
  .asset-grid {
    grid-template-columns: 1fr;
  }
}
</style>
