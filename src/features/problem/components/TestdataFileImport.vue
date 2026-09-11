<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  detectTestCasePairs,
  pairsToDraftCases,
  type ImportedFile,
} from '../testdata-draft'
import type { TestCaseInput } from '../types'

/**
 * 测试数据文件导入（交互参考 LibreOJ judge-settings）：
 * 拖拽或选择文件（支持拖入文件夹，递归读取），按 `.in` ↔ `.out`/`.ans`
 * 同名配对自动生成测试点，配对预览确认后再写入草稿。
 *
 * 说明：后端暂无题目文件上传端点（openapi 仅有下载预签名），
 * 因此文件内容以 TestAsset.text 读入，单文件超过 2MB 跳过并提示。
 */
const emit = defineEmits<{
  import: [cases: TestCaseInput[]]
}>()

const MAX_TEXT_BYTES = 2 * 1024 * 1024

const files = ref<ImportedFile[]>([])
const invalidFiles = ref<{ name: string; reason: string }[]>([])
const isReading = ref(false)
const isDragOver = ref(false)
const fileInput = ref<HTMLInputElement | null>(null)

const detection = computed(() => detectTestCasePairs(files.value))

function readFileAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result ?? ''))
    reader.onerror = () => reject(new Error(file.name))
    reader.readAsText(file)
  })
}

/** 拖入文件夹时递归展开（webkitGetAsEntry）。 */
async function collectFilesFromDataTransfer(
  items: DataTransferItemList,
): Promise<File[]> {
  const entries: FileSystemEntry[] = []
  for (const item of Array.from(items)) {
    const entry = item.webkitGetAsEntry?.()
    if (entry) entries.push(entry)
  }
  const result: File[] = []

  async function walk(entry: FileSystemEntry): Promise<void> {
    if (entry.isFile) {
      const fileEntry = entry as FileSystemFileEntry
      await new Promise<void>((resolve) => {
        fileEntry.file(
          (file) => {
            // 保留相对路径形态的文件名（folder/1.in）。
            const named = Object.defineProperty(file, 'name', {
              value: fileEntry.fullPath.replace(/^\/+/, ''),
            }) as File
            result.push(named)
            resolve()
          },
          () => resolve(),
        )
      })
      return
    }
    if (entry.isDirectory) {
      const reader = (entry as FileSystemDirectoryEntry).createReader()
      await new Promise<void>((resolve) => {
        reader.readEntries(
          async (children) => {
            for (const child of children) await walk(child)
            resolve()
          },
          () => resolve(),
        )
      })
    }
  }

  for (const entry of entries) await walk(entry)
  return result
}

async function ingestFiles(incoming: File[]) {
  isReading.value = true
  try {
    for (const file of incoming) {
      if (file.size > MAX_TEXT_BYTES) {
        invalidFiles.value.push({
          name: file.name,
          reason: 'tooLarge',
        })
        continue
      }
      try {
        files.value.push({
          name: file.name,
          size: file.size,
          text: await readFileAsText(file),
        })
      } catch {
        invalidFiles.value.push({ name: file.name, reason: 'unreadable' })
      }
    }
  } finally {
    isReading.value = false
  }
}

async function onDrop(event: DragEvent) {
  isDragOver.value = false
  if (!event.dataTransfer) return
  event.preventDefault()
  if (event.dataTransfer.items.length > 0) {
    void ingestFiles(await collectFilesFromDataTransfer(event.dataTransfer.items))
    return
  }
  void ingestFiles(Array.from(event.dataTransfer.files))
}

function onPick(event: Event) {
  const target = event.target as HTMLInputElement
  void ingestFiles(Array.from(target.files ?? []))
  target.value = ''
}

function removeFile(name: string) {
  files.value = files.value.filter((file) => file.name !== name)
}

function clearAll() {
  files.value = []
  invalidFiles.value = []
}

function applyImport() {
  const cases = pairsToDraftCases(detection.value.pairs)
  if (cases.length === 0) return
  emit('import', cases)
  clearAll()
}

function formatSize(size: number): string {
  if (size < 1024) return `${size} B`
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KiB`
  return `${(size / 1024 / 1024).toFixed(1)} MiB`
}
</script>

<template>
  <div class="testdata-import">
    <div
      class="import-dropzone"
      :class="{ 'import-dropzone--over': isDragOver }"
      @dragover.prevent="isDragOver = true"
      @dragleave="isDragOver = false"
      @drop="onDrop"
      @click="fileInput?.click()"
    >
      <p class="import-dropzone-title">
        {{ $t('testdata.importHint') }}
      </p>
      <p class="muted import-dropzone-sub">
        {{ $t('testdata.importFormats') }}
      </p>
      <input
        ref="fileInput"
        type="file"
        multiple
        hidden
        @change="onPick"
      >
    </div>

    <p
      v-for="item in invalidFiles"
      :key="item.name"
      class="error-message"
    >
      {{
        item.reason === 'tooLarge'
          ? $t('testdata.importTooLarge', { name: item.name })
          : $t('testdata.importUnreadable', { name: item.name })
      }}
    </p>

    <template v-if="files.length > 0">
      <div class="import-pairs">
        <div class="import-pairs-head">
          <strong>{{ $t('testdata.importPreview') }}</strong>
          <span class="muted">
            {{ $t('testdata.importPairCount', { count: detection.pairs.length }) }}
          </span>
        </div>
        <div
          v-for="(pair, index) in detection.pairs"
          :key="pair.input?.name ?? index"
          class="import-pair-row"
        >
          <span class="mono">{{ pair.input?.name ?? '—' }}</span>
          <span class="mono">{{ pair.output?.name ?? $t('testdata.importNoOutput') }}</span>
          <span class="muted">{{ formatSize((pair.input?.size ?? 0) + (pair.output?.size ?? 0)) }}</span>
          <button
            v-if="pair.input"
            class="secondary-action"
            type="button"
            @click="removeFile(pair.input.name)"
          >
            ✕
          </button>
        </div>
      </div>

      <p
        v-if="detection.unmatched.length > 0"
        class="muted import-unmatched"
      >
        {{ $t('testdata.importUnmatched') }}：
        <span
          v-for="file in detection.unmatched"
          :key="file.name"
          class="mono"
        >{{ file.name }}</span>
      </p>

      <div class="import-actions">
        <button
          class="primary"
          type="button"
          :disabled="isReading || detection.pairs.length === 0"
          @click="applyImport"
        >
          {{ $t('testdata.importApply', { count: detection.pairs.length }) }}
        </button>
        <button
          class="secondary"
          type="button"
          @click="clearAll"
        >
          {{ $t('testdata.importClear') }}
        </button>
      </div>
    </template>
    <p
      v-else-if="isReading"
      class="muted"
    >
      {{ $t('common.loading') }}
    </p>
  </div>
</template>

<style scoped>
.import-dropzone {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 28px 16px;
  border: 2px dashed color-mix(in srgb, currentColor 25%, transparent);
  border-radius: 10px;
  cursor: pointer;
  text-align: center;
  transition: border-color 0.15s ease;
}

.import-dropzone--over {
  border-color: currentColor;
  background: color-mix(in srgb, currentColor 5%, transparent);
}

.import-dropzone-title {
  font-weight: 600;
}

.import-dropzone-sub {
  font-size: 13px;
}

.import-pairs {
  margin-top: 12px;
  border: 1px solid color-mix(in srgb, currentColor 12%, transparent);
  border-radius: 8px;
  max-height: 240px;
  overflow: auto;
}

.import-pairs-head {
  display: flex;
  justify-content: space-between;
  padding: 8px 12px;
  font-size: 13px;
  border-bottom: 1px solid color-mix(in srgb, currentColor 12%, transparent);
  position: sticky;
  top: 0;
  background: inherit;
}

.import-pair-row {
  display: grid;
  grid-template-columns: 1fr 1fr auto auto;
  gap: 8px;
  align-items: center;
  padding: 6px 12px;
  font-size: 13px;
}

.import-unmatched {
  margin-top: 8px;
  font-size: 13px;
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.import-actions {
  display: flex;
  gap: 8px;
  margin-top: 12px;
}
</style>
