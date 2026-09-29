<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { JudgeAsset } from '../judge-config'
import { SOURCE_LIMIT } from '../judge-config'
import CodeEditor from '../../../shared/components/CodeEditor.vue'
import FileUploadField from '../../file/FileUploadField.vue'
import type { StoredFile } from '../../file/types'
import { fileApi, binaryContent } from '../../file/api'
import { notify } from '../../../shared/notifications/notifications'
import { getApiErrorMessage } from '../../../shared/api/http'
const model = defineModel<JudgeAsset>({ required: true })
const props = defineProps<{ label: string; slug?: string }>()
const emit = defineEmits<{ busy: [value: boolean] }>()
const { t } = useI18n()
const plain = ref(
    localStorage.getItem('oj.submission.disableAdvancedEditor') === 'true',
  ),
  uploading = ref(false)
const mode = computed({
  get: () => (model.value.fileId !== undefined ? 'file' : 'text'),
  set: (value: string) => {
    model.value = value === 'file' ? { fileId: '' } : { text: '' }
  },
})
const text = computed({
  get: () => model.value.text ?? '',
  set: (value: string) => {
    model.value = { text: value }
  },
})
const fileId = computed({
  get: () => model.value.fileId ?? '',
  set: (value: string) => {
    model.value = { fileId: value }
  },
})
async function upload(event: Event) {
  const input = event.target as HTMLInputElement,
    file = input.files?.[0]
  if (!file) return
  uploading.value = true
  emit('busy', true)
  try {
    if (!props.slug) {
      if (file.size > SOURCE_LIMIT)
        throw new Error(t('judgeConfig.assetInvalid'))
      model.value = {
        text: new TextDecoder('utf-8', { fatal: true }).decode(
          await file.arrayBuffer(),
        ),
      }
    } else {
      const result = await fileApi.upload({
        category: 'testdata',
        problemSlug: props.slug,
        contentType: 'text/x-c++src',
        ...(await binaryContent(file)),
      })
      model.value = { fileId: result.id }
    }
  } catch (error) {
    notify(getApiErrorMessage(error), 'error')
  } finally {
    input.value = ''
    uploading.value = false
    emit('busy', false)
  }
}
</script>
<template>
  <div class="judge-asset">
    <div class="inline-toolbar">
      <strong>{{ label }}</strong><select
        v-model="mode"
        :aria-label="label"
        :disabled="uploading"
      >
        <option value="text">
          {{ $t('judgeConfig.inline') }}
        </option>
        <option value="file">
          {{ $t('judgeConfig.file') }}
        </option>
      </select>
    </div>
    <template v-if="mode === 'text'">
      <label class="checkbox-label"><input
        v-model="plain"
        type="checkbox"
      >{{
        $t('problemSubmit.disableAdvancedEditor')
      }}</label>
      <textarea
        v-if="plain"
        v-model="text"
        rows="8"
        class="mono"
        spellcheck="false"
        :aria-label="label"
      />
      <CodeEditor
        v-else
        v-model="text"
        language="cpp"
      />
    </template>
    <input
      v-else
      v-model="fileId"
      :aria-label="label + ' UUID'"
      placeholder="UUID"
    >
    <FileUploadField
      v-if="slug"
      category="testdata"
      :problem-slug="slug"
      accept=".cpp,.cc,.cxx,.h,.hpp,.txt"
      :button-label="$t('judgeConfig.upload', { name: label })"
      @uploaded="(file: StoredFile) => (model = { fileId: file.id })"
    />
    <label v-else>{{
      $t('judgeConfig.readFile', { name: label })
    }}<input
      type="file"
      :disabled="uploading"
      @change="upload"
    ></label>
    <small
      v-if="!slug"
      class="muted"
    >{{
      $t('judgeConfig.createFileHint')
    }}</small>
  </div>
</template>
<style scoped>
.judge-asset {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}
.inline-toolbar {
  justify-content: space-between;
}
textarea {
  white-space: pre;
  overflow: auto;
}
</style>
