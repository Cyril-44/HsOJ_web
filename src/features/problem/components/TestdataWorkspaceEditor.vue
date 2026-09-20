<script setup lang="ts">
import { computed, nextTick, ref, toRaw, watch } from 'vue'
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
  uploading = ref(false),
  /** 弹窗标题序号：编辑取原序号，新建取组内末尾 +1。 */
  caseNo = ref(1)
/** 编辑已有测试点前的快照，「放弃」时还原。 */
let snapshot: DraftCase | undefined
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
function otherGroupNames(group: DraftGroup): string[] {
  return model.value.groups
    .filter((other) => other !== group && other.name.trim())
    .map((other) => other.name.trim())
}

function toggleDependency(group: DraftGroup, name: string) {
  const list = group.dependencyGroupNames
  const index = list.indexOf(name)
  if (index >= 0) list.splice(index, 1)
  else list.push(name)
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
  // 放弃编辑时用于还原的快照。item 来自 v-for 的是响应式 Proxy，
  // structuredClone 无法克隆代理（DataCloneError），必须先 toRaw。
  snapshot = structuredClone(toRaw(item))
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
  caseNo.value = group.cases.length + 1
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
  snapshot = undefined
  pendingGroup = undefined
  selected.value = undefined
  dialog.value?.close()
}

function editCase(group: DraftGroup, item: DraftCase) {
  caseNo.value = group.cases.findIndex((c) => c.key === item.key) + 1
  void open(item)
}

/** 放弃：新增直接丢弃；编辑还原为打开前的快照。 */
function discard() {
  if (uploading.value) return
  const item = selected.value
  if (!pendingGroup && item && snapshot) {
    for (const group of model.value.groups) {
      const index = group.cases.findIndex((c) => c.key === item.key)
      if (index >= 0) {
        group.cases.splice(index, 1, snapshot)
        break
      }
    }
  }
  snapshot = undefined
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
    <div class="workspace-toolbar">
      <label class="toolbar-field">{{ $t('testdata.type') }}<select v-model="model.typeCode">
        <option
          v-for="type in types"
          :key="type"
          :value="type"
        >
          {{ $t(`testdataWorkspace.types.${type}`) }}
        </option>
      </select></label>
      <label class="toolbar-field toolbar-field--check"><input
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
        class="subtask-head"
      >
        <input
          v-model="group.name"
          class="subtask-name"
          :aria-label="$t('testdata.name')"
        >
        <label class="subtask-score">{{ $t('testdataWorkspace.score')
        }}<input
          v-model.number="group.scoreWeight"
          type="number"
          min="0"
        ></label>
        <select
          v-model="group.scoringType"
          class="subtask-scoring"
          :aria-label="$t('testdataWorkspace.scoring')"
        >
          <option value="group_min">
            {{ $t('testdataWorkspace.allOrNothing') }}
          </option>
          <option value="sum">
            {{ $t('testdataWorkspace.sum') }}
          </option>
        </select>
        <div
          v-if="otherGroupNames(group).length > 0"
          class="subtask-deps"
        >
          <span class="subtask-deps-label">{{ $t('testdataWorkspace.deps') }}</span>
          <button
            v-for="name in otherGroupNames(group)"
            :key="name"
            type="button"
            class="subtask-dep-chip"
            :class="{ 'subtask-dep-chip--on': group.dependencyGroupNames.includes(name) }"
            :title="$t('testdataWorkspace.depsToggle', { name })"
            @click="toggleDependency(group, name)"
          >
            {{ name }}
          </button>
        </div>
        <button
          type="button"
          class="subtask-remove"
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
          @click="editCase(group, item)"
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
        <div class="case-window-head">
          <h2 class="mono">
            {{ $t('testdata.caseNoTitle', { n: caseNo }) }}
          </h2>
          <span class="case-window-actions">
            <button
              type="button"
              class="case-head-btn case-head-btn--discard"
              :disabled="uploading"
              @click="discard"
            >
              {{ $t('testdata.discard') }}
            </button>
            <button
              type="button"
              class="case-head-btn case-head-btn--done"
              :disabled="uploading"
              @click="close"
            >
              {{ $t('testdata.done') }}
            </button>
          </span>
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
/* 顶部工具栏：覆盖全局 label grid / checkbox-label min-height，保证一行对齐 */
.workspace-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
}
.toolbar-field {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 0;
}
.toolbar-field--check {
  gap: 6px;
  cursor: pointer;
  user-select: none;
}
.toolbar-field--check input {
  width: 16px;
  height: 16px;
  margin: 0;
}
/* 组头：名称 / 分值 / 策略 / 依赖 chips / 删除 */
.subtask-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}
.subtask-name {
  flex: 1 1 140px;
  min-width: 120px;
}
.subtask-score {
  display: flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
}
.subtask-score input {
  width: 84px;
}
.subtask-scoring {
  flex: none;
}
.subtask-deps {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.subtask-deps-label {
  font-size: 13px;
  opacity: 0.7;
  white-space: nowrap;
}
.subtask-dep-chip {
  width: auto;
  flex: none;
  white-space: nowrap;
  padding: 3px 12px;
  border-radius: 999px;
  font: inherit;
  font-size: 12px;
  cursor: pointer;
  border: 1px solid color-mix(in srgb, currentColor 30%, transparent);
  background: none;
  color: inherit;
  opacity: 0.75;
}
.subtask-dep-chip--on {
  background: color-mix(in srgb, #4c6ef5 14%, transparent);
  border-color: #4c6ef5;
  color: #4c6ef5;
  opacity: 1;
  font-weight: 600;
}
.subtask-remove {
  width: auto;
  flex: none;
  white-space: nowrap;
  padding: 6px 14px;
  border-radius: 8px;
  font: inherit;
  font-size: 13px;
  cursor: pointer;
  margin-left: auto;
  border: 1px solid color-mix(in srgb, #e5484d 45%, transparent);
  background: none;
  color: #e5484d;
}
.subtask-remove:disabled {
  opacity: 0.45;
  cursor: not-allowed;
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
.case-window-head {
  position: sticky;
  top: -24px; /* 抵消 dialog padding，滚动时头部分隔线贴住顶部 */
  z-index: 1;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin: -24px -24px 0;
  padding: 14px 24px;
  background: var(--surface, #fff);
  border-bottom: 1px solid var(--border);
}
.case-window-head h2 {
  margin: 0;
  font-size: 16px;
}
.case-window-actions {
  display: inline-flex;
  gap: 8px;
}
/* 紧凑按钮：显式收缩宽度，避免继承通栏按钮样式被拉长 */
.case-head-btn {
  width: auto;
  flex: none;
  padding: 6px 18px;
  border-radius: 8px;
  font: inherit;
  font-size: 13px;
  cursor: pointer;
  border: 1px solid transparent;
}
.case-head-btn--discard {
  background: none;
  color: inherit;
  opacity: 0.75;
  border-color: color-mix(in srgb, currentColor 25%, transparent);
}
.case-head-btn--discard:hover:not(:disabled) {
  opacity: 1;
}
.case-head-btn--done {
  color: #fff;
  background: #4c6ef5;
}
.case-head-btn--done:hover:not(:disabled) {
  background: #3b5bdb;
}
.case-head-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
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
