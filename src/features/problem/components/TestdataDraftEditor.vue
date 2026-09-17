<script setup lang="ts">
import { useNotificationMessage } from '../../../shared/notifications/notifications'
import { computed, ref } from 'vue'
import {
  assetSummary,
  countCases,
  createDraftCase,
  createDraftGroup,
  type DraftCase,
  type DraftGroup,
} from '../testdata-draft'
import type { TestCaseInput, TestCaseType } from '../types'
import TestdataFileImport from './TestdataFileImport.vue'

/**
 * 测试数据草稿编辑器（交互参考 LibreOJ SubtasksEditor）：
 * 分组 = subtask 卡片，测试点在卡片内行内管理与编辑；
 * 所有编辑都发生在本地草稿，由父页面一次性 create/patch 提交，
 * 避免细粒度端点逐条调用造成的「一次添加 = 一个不可变修订」。
 */
const props = defineProps<{
  modelValue: DraftGroup[]
}>()
const emit = defineEmits<{
  'update:modelValue': [groups: DraftGroup[]]
}>()

const CASE_TYPES: TestCaseType[] = [
  'traditional',
  'interactive',
  'communication',
  'output_only',
]

/* ------------------------------ 组操作 ------------------------------ */

function replaceGroups(next: DraftGroup[]) {
  emit('update:modelValue', next)
}

function addGroup() {
  replaceGroups([...props.modelValue, createDraftGroup({ name: nextGroupName() })])
}

function nextGroupName(): string {
  const base = 'group'
  let index = props.modelValue.length + 1
  while (props.modelValue.some((group) => group.name === `${base}${index}`)) {
    index += 1
  }
  return `${base}${index}`
}

function removeGroup(groupKey: string) {
  replaceGroups(props.modelValue.filter((group) => group.key !== groupKey))
}

function moveGroup(groupKey: string, offset: -1 | 1) {
  const index = props.modelValue.findIndex((group) => group.key === groupKey)
  const target = index + offset
  if (index < 0 || target < 0 || target >= props.modelValue.length) return
  const next = [...props.modelValue]
  ;[next[index], next[target]] = [next[target], next[index]]
  replaceGroups(next)
}

function parseJsonObject(text: string): Record<string, unknown> | null {
  if (!text.trim()) return {}
  try {
    const parsed = JSON.parse(text) as unknown
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return null
    }
    return parsed as Record<string, unknown>
  } catch {
    return null
  }
}

const groupConfigErrors = ref<Record<string, boolean>>({})
/** 校验器 JSON 的本地文本缓存：避免输入中途被格式化重排（光标跳动）。 */
const groupConfigText = ref<Record<string, string>>({})

function configTextOf(group: DraftGroup): string {
  if (groupConfigText.value[group.key] === undefined) {
    groupConfigText.value[group.key] = group.checkerConfig
      ? JSON.stringify(group.checkerConfig, null, 2)
      : ''
  }
  return groupConfigText.value[group.key]
}

function onGroupConfigInput(group: DraftGroup, text: string) {
  groupConfigText.value[group.key] = text
  const parsed = parseJsonObject(text)
  groupConfigErrors.value[group.key] = parsed === null
  if (parsed !== null) group.checkerConfig = parsed
}

/* ---------------------------- 用例编辑表单 ---------------------------- */

type CaseForm = {
  type: TestCaseType
  weight: number
  inputText: string
  outputText: string
  keepInputFileId: string | null
  keepOutputFileId: string | null
  configJson: string
}

const editingKey = ref<string | null>(null)
const editingGroupKey = ref<string | null>(null)
const caseForm = ref<CaseForm | null>(null)
const caseFormError = useNotificationMessage('error', true)

function emptyForm(): CaseForm {
  return {
    type: 'traditional',
    weight: 1,
    inputText: '',
    outputText: '',
    keepInputFileId: null,
    keepOutputFileId: null,
    configJson: '',
  }
}

function beginCreate(groupKey: string) {
  editingKey.value = null
  editingGroupKey.value = groupKey
  caseForm.value = emptyForm()
  caseFormError.value = ''
}

function beginEdit(groupKey: string, item: DraftCase) {
  editingKey.value = item.key
  editingGroupKey.value = groupKey
  caseFormError.value = ''
  caseForm.value = {
    type: item.type,
    weight: item.weight ?? 1,
    inputText: item.input?.text ?? '',
    outputText: item.expectedOutput?.text ?? '',
    keepInputFileId: item.input?.fileId ?? null,
    keepOutputFileId: item.expectedOutput?.fileId ?? null,
    configJson: item.config ? JSON.stringify(item.config, null, 2) : '',
  }
}

function closeForm() {
  editingKey.value = null
  editingGroupKey.value = null
  caseForm.value = null
  caseFormError.value = ''
}

const groupOfEditing = computed(() =>
  props.modelValue.find((group) => group.key === editingGroupKey.value),
)

function applyCaseForm() {
  const group = groupOfEditing.value
  const form = caseForm.value
  if (!group || !form) return
  const config = parseJsonObject(form.configJson)
  if (config === null) {
    caseFormError.value = 'testdata.invalidJson'
    return
  }
  const input =
    form.inputText !== ''
      ? { text: form.inputText }
      : form.keepInputFileId
        ? { fileId: form.keepInputFileId }
        : undefined
  const expectedOutput =
    form.outputText !== ''
      ? { text: form.outputText }
      : form.keepOutputFileId
        ? { fileId: form.keepOutputFileId }
        : undefined
  const payload: TestCaseInput = {
    type: form.type,
    input,
    expectedOutput,
    weight: form.weight,
    ...(Object.keys(config).length > 0 ? { config } : {}),
  }
  if (editingKey.value) {
    const index = group.cases.findIndex((item) => item.key === editingKey.value)
    if (index >= 0) {
      group.cases.splice(index, 1, { ...group.cases[index], ...payload })
    }
  } else {
    group.cases.push(createDraftCase(payload))
  }
  closeForm()
}

function removeCase(groupKey: string, caseKey: string) {
  const group = props.modelValue.find((item) => item.key === groupKey)
  if (!group) return
  group.cases = group.cases.filter((item) => item.key !== caseKey)
  if (editingKey.value === caseKey) closeForm()
}

function moveCase(groupKey: string, caseKey: string, offset: -1 | 1) {
  const group = props.modelValue.find((item) => item.key === groupKey)
  if (!group) return
  const index = group.cases.findIndex((item) => item.key === caseKey)
  const target = index + offset
  if (index < 0 || target < 0 || target >= group.cases.length) return
  ;[group.cases[index], group.cases[target]] = [group.cases[target], group.cases[index]]
}

/* ------------------------------ 文件导入 ------------------------------ */

const isImportOpen = ref(false)
const importTarget = ref('__new__')

function onImportCases(cases: TestCaseInput[]) {
  if (importTarget.value === '__new__') {
    const group = createDraftGroup({ name: nextGroupName(), scoreWeight: 100 })
    group.cases = cases.map((item) => createDraftCase(item))
    replaceGroups([...props.modelValue, group])
    return
  }
  const group = props.modelValue.find((item) => item.key === importTarget.value)
  if (group) group.cases.push(...cases.map((item) => createDraftCase(item)))
}

/* ------------------------------- 统计 ------------------------------- */

const totalCases = computed(() => countCases(props.modelValue))
const totalWeight = computed(() =>
  props.modelValue.reduce(
    (sum, group) => sum + (group.scoreWeight ?? 0),
    0,
  ),
)
</script>

<template>
  <div class="testdata-editor">
    <div class="testdata-editor-toolbar">
      <span class="muted">
        {{ $t('testdata.draftStats', { groups: modelValue.length, cases: totalCases }) }}
        <template v-if="modelValue.length > 0">
          · {{ $t('testdata.totalWeight') }} {{ totalWeight }}
        </template>
      </span>
      <div class="testdata-editor-toolbar-actions">
        <button
          class="secondary"
          type="button"
          @click="isImportOpen = !isImportOpen"
        >
          {{ $t('testdata.importFiles') }}
        </button>
        <button
          class="secondary"
          type="button"
          @click="addGroup"
        >
          {{ $t('testdata.addGroup') }}
        </button>
      </div>
    </div>

    <!-- 文件导入（LibreOJ 式：同名 .in/.out 自动配对成测试点） -->
    <div
      v-if="isImportOpen"
      class="card testdata-import-panel"
    >
      <label class="testdata-import-target">
        {{ $t('testdata.importTarget') }}
        <select v-model="importTarget">
          <option value="__new__">
            {{ $t('testdata.importToNewGroup') }}
          </option>
          <option
            v-for="group in modelValue"
            :key="group.key"
            :value="group.key"
            :disabled="!group.name.trim()"
          >
            {{ group.name || $t('testdata.unnamedGroup') }}
          </option>
        </select>
      </label>
      <TestdataFileImport @import="onImportCases" />
    </div>

    <div
      v-if="modelValue.length === 0"
      class="card status-card"
    >
      <p>{{ $t('testdata.emptyDraft') }}</p>
      <button
        class="primary"
        type="button"
        @click="addGroup"
      >
        {{ $t('testdata.addGroup') }}
      </button>
    </div>

    <!-- 分组卡片（subtask 卡） -->
    <div
      v-for="(group, index) in modelValue"
      :key="group.key"
      class="card testdata-group-card"
    >
      <div class="testdata-group-head">
        <span class="testdata-group-ordinal">#{{ index + 1 }}</span>
        <label class="testdata-group-name">
          {{ $t('testdata.name') }}
          <input
            v-model="group.name"
            maxlength="128"
            :placeholder="$t('testdata.groupNamePlaceholder')"
          >
        </label>
        <label class="testdata-group-weight">
          {{ $t('testdata.weight') }}
          <input
            v-model.number="group.scoreWeight"
            type="number"
            min="0"
            step="any"
          >
        </label>
        <label class="testdata-group-scoring">
          {{ $t('testdata.scoringType') }}
          <select v-model="group.scoringType">
            <option value="sum">{{ $t('testdata.scoringSum') }}</option>
            <option value="group_min">{{ $t('testdata.scoringGroupMin') }}</option>
          </select>
        </label>
        <label class="testdata-group-dependency">
          {{ $t('testdata.dependency') }}
          <select v-model="group.dependencyGroupName">
            <option value="">
              {{ $t('testdata.noDependency') }}
            </option>
            <option
              v-for="other in modelValue.filter((item) => item !== group && item.name.trim())"
              :key="other.key"
              :value="other.name"
            >
              {{ other.name }}
            </option>
          </select>
        </label>
        <div class="testdata-group-actions">
          <button
            class="secondary-action"
            type="button"
            :title="$t('testdata.moveUp')"
            :disabled="index === 0"
            @click="moveGroup(group.key, -1)"
          >
            ↑
          </button>
          <button
            class="secondary-action"
            type="button"
            :title="$t('testdata.moveDown')"
            :disabled="index === modelValue.length - 1"
            @click="moveGroup(group.key, 1)"
          >
            ↓
          </button>
          <button
            class="secondary-action testdata-danger"
            type="button"
            @click="removeGroup(group.key)"
          >
            {{ $t('testdata.deleteGroup') }}
          </button>
        </div>
      </div>

      <details class="testdata-group-config">
        <summary>{{ $t('testdata.checkerConfig') }}</summary>
        <textarea
          :value="configTextOf(group)"
          rows="4"
          class="mono"
          :placeholder="'{}'"
          @input="onGroupConfigInput(group, ($event.target as HTMLTextAreaElement).value)"
        />
        <p
          v-if="groupConfigErrors[group.key]"
          class="error-message"
        >
          {{ $t('testdata.invalidJson') }}
        </p>
      </details>

      <!-- 用例表 -->
      <div
        v-if="group.cases.length > 0"
        class="testdata-case-table"
      >
        <div class="testdata-case-row testdata-case-head">
          <span>#</span>
          <span>{{ $t('testdata.type') }}</span>
          <span>{{ $t('testdata.caseInput') }}</span>
          <span>{{ $t('testdata.caseOutput') }}</span>
          <span>{{ $t('testdata.weight') }}</span>
          <span>{{ $t('common.actions') }}</span>
        </div>
        <template
          v-for="(item, caseIndex) in group.cases"
          :key="item.key"
        >
          <div class="testdata-case-row">
            <span class="mono">{{ caseIndex + 1 }}</span>
            <span><code>{{ item.type }}</code></span>
            <span
              class="mono"
              :title="item.input?.text"
            >{{ assetSummary(item.input) || '—' }}</span>
            <span
              class="mono"
              :title="item.expectedOutput?.text"
            >{{ assetSummary(item.expectedOutput) || '—' }}</span>
            <input
              v-model.number="item.weight"
              class="testdata-case-weight"
              type="number"
              min="0"
              step="any"
            >
            <span class="testdata-case-actions">
              <button
                class="secondary-action"
                type="button"
                :title="$t('testdata.moveUp')"
                :disabled="caseIndex === 0"
                @click="moveCase(group.key, item.key, -1)"
              >
                ↑
              </button>
              <button
                class="secondary-action"
                type="button"
                :title="$t('testdata.moveDown')"
                :disabled="caseIndex === group.cases.length - 1"
                @click="moveCase(group.key, item.key, 1)"
              >
                ↓
              </button>
              <button
                class="secondary-action"
                type="button"
                @click="beginEdit(group.key, item)"
              >
                {{ $t('common.edit') }}
              </button>
              <button
                class="secondary-action testdata-danger"
                type="button"
                @click="removeCase(group.key, item.key)"
              >
                ✕
              </button>
            </span>
          </div>

          <!-- 用例编辑表单（行内展开） -->
          <div
            v-if="editingKey === item.key && editingGroupKey === group.key && caseForm"
            class="testdata-case-form"
          >
            <div class="testdata-case-form-grid">
              <label>
                {{ $t('testdata.type') }}
                <select v-model="caseForm.type">
                  <option
                    v-for="type in CASE_TYPES"
                    :key="type"
                    :value="type"
                  >
                    {{ type }}
                  </option>
                </select>
              </label>
              <label>
                {{ $t('testdata.weight') }}
                <input
                  v-model.number="caseForm.weight"
                  type="number"
                  min="0"
                  step="any"
                >
              </label>
            </div>
            <p
              v-if="caseForm.keepInputFileId || caseForm.keepOutputFileId"
              class="muted testdata-file-hint"
            >
              {{ $t('testdata.fileIdHint') }}
            </p>
            <label class="testdata-asset-field">
              {{ $t('testdata.caseInput') }}
              <input
                v-model="caseForm.keepInputFileId"
                :disabled="!!caseForm.inputText"
                :placeholder="$t('files.existingId')"
              >
              <textarea
                v-model="caseForm.inputText"
                rows="4"
                class="mono"
                :placeholder="$t('testdata.assetPlaceholder')"
              />
              <span class="muted">{{ $t('testdata.charCount', { n: caseForm.inputText.length }) }}</span>
            </label>
            <label class="testdata-asset-field">
              {{ $t('testdata.caseOutput') }}
              <input
                v-model="caseForm.keepOutputFileId"
                :disabled="!!caseForm.outputText"
                :placeholder="$t('files.existingId')"
              >
              <textarea
                v-model="caseForm.outputText"
                rows="4"
                class="mono"
                :placeholder="$t('testdata.assetPlaceholder')"
              />
              <span class="muted">{{ $t('testdata.charCount', { n: caseForm.outputText.length }) }}</span>
            </label>
            <details>
              <summary>{{ $t('testdata.advancedConfig') }}</summary>
              <textarea
                v-model="caseForm.configJson"
                rows="4"
                class="mono"
                placeholder="{}"
              />
            </details>

            <div class="testdata-case-form-actions">
              <button
                class="primary"
                type="button"
                @click="applyCaseForm"
              >
                {{ $t('common.confirm') }}
              </button>
              <button
                class="secondary"
                type="button"
                @click="closeForm"
              >
                {{ $t('common.cancel') }}
              </button>
            </div>
          </div>
        </template>
      </div>
      <p
        v-else
        class="muted testdata-empty-group"
      >
        {{ $t('testdata.emptyGroupHint') }}
      </p>

      <!-- 新建用例表单 -->
      <div
        v-if="editingGroupKey === group.key && !editingKey && caseForm"
        class="testdata-case-form testdata-case-form--new"
      >
        <h4>{{ $t('testdata.addCase') }}</h4>
        <div class="testdata-case-form-grid">
          <label>
            {{ $t('testdata.type') }}
            <select v-model="caseForm.type">
              <option
                v-for="type in CASE_TYPES"
                :key="type"
                :value="type"
              >
                {{ type }}
              </option>
            </select>
          </label>
          <label>
            {{ $t('testdata.weight') }}
            <input
              v-model.number="caseForm.weight"
              type="number"
              min="0"
              step="any"
            >
          </label>
        </div>
        <label class="testdata-asset-field">
          {{ $t('testdata.caseInput') }}
          <input
            v-model="caseForm.keepInputFileId"
            :disabled="!!caseForm.inputText"
            :placeholder="$t('files.existingId')"
          >
          <textarea
            v-model="caseForm.inputText"
            rows="4"
            class="mono"
            :placeholder="$t('testdata.assetPlaceholder')"
          />
          <span class="muted">{{ $t('testdata.charCount', { n: caseForm.inputText.length }) }}</span>
        </label>
        <label class="testdata-asset-field">
          {{ $t('testdata.caseOutput') }}
          <input
            v-model="caseForm.keepOutputFileId"
            :disabled="!!caseForm.outputText"
            :placeholder="$t('files.existingId')"
          >
          <textarea
            v-model="caseForm.outputText"
            rows="4"
            class="mono"
            :placeholder="$t('testdata.assetPlaceholder')"
          />
          <span class="muted">{{ $t('testdata.charCount', { n: caseForm.outputText.length }) }}</span>
        </label>
        <details>
          <summary>{{ $t('testdata.advancedConfig') }}</summary>
          <textarea
            v-model="caseForm.configJson"
            rows="4"
            class="mono"
            placeholder="{}"
          />
        </details>

        <div class="testdata-case-form-actions">
          <button
            class="primary"
            type="button"
            @click="applyCaseForm"
          >
            {{ $t('testdata.addCase') }}
          </button>
          <button
            class="secondary"
            type="button"
            @click="closeForm"
          >
            {{ $t('common.cancel') }}
          </button>
        </div>
      </div>

      <button
        v-else
        class="secondary testdata-add-case"
        type="button"
        @click="beginCreate(group.key)"
      >
        + {{ $t('testdata.addCase') }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.testdata-editor {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.testdata-editor-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  font-size: 14px;
}

.testdata-editor-toolbar-actions {
  display: flex;
  gap: 8px;
}

.testdata-import-panel {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.testdata-import-target {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 14px;
}

.testdata-group-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.testdata-group-head {
  display: flex;
  flex-wrap: wrap;
  align-items: end;
  gap: 12px;
}

.testdata-group-ordinal {
  font-weight: 700;
  font-size: 15px;
  align-self: center;
}

.testdata-group-head label {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
  opacity: 0.9;
}

.testdata-group-name input {
  width: 160px;
}

.testdata-group-weight input {
  width: 90px;
}

.testdata-group-dependency select {
  max-width: 160px;
}

.testdata-group-actions {
  display: flex;
  gap: 6px;
  margin-left: auto;
  align-self: end;
}

.testdata-group-config summary {
  cursor: pointer;
  font-size: 13px;
  opacity: 0.75;
}

.testdata-case-table {
  border: 1px solid color-mix(in srgb, currentColor 12%, transparent);
  border-radius: 8px;
  overflow: hidden;
}

.testdata-case-row {
  display: grid;
  grid-template-columns: 36px 110px 1fr 1fr 90px minmax(180px, auto);
  gap: 8px;
  align-items: center;
  padding: 8px 12px;
  font-size: 13px;
}

.testdata-case-head {
  font-weight: 600;
  font-size: 12px;
  background: color-mix(in srgb, currentColor 5%, transparent);
}

.testdata-case-row:not(.testdata-case-head) {
  border-top: 1px solid color-mix(in srgb, currentColor 8%, transparent);
}

.testdata-case-weight {
  width: 100%;
}

.testdata-case-actions {
  display: inline-flex;
  gap: 4px;
  justify-content: flex-end;
}

.testdata-case-form {
  padding: 12px;
  border-top: 2px dashed color-mix(in srgb, currentColor 20%, transparent);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.testdata-case-form-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
}

.testdata-case-form-grid label {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 13px;
}

.testdata-asset-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 13px;
}

.testdata-file-hint {
  font-size: 12px;
}

.testdata-case-form-actions {
  display: flex;
  gap: 8px;
}

.testdata-add-case {
  align-self: flex-start;
}

.testdata-danger {
  color: #e5484d;
}

.testdata-empty-group {
  font-size: 13px;
}
</style>
