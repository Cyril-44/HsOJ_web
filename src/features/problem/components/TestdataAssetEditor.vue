<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { TestAsset } from '../types'
import { previewable, testdataWorkspaceApi } from '../testdata-workspace'
import { fileApi, binaryContent } from '../../file/api'
import TestdataFilePolicy from '../../file/TestdataFilePolicy.vue'
import { getApiErrorMessage } from '../../../shared/api/http'
import { notify } from '../../../shared/notifications/notifications'
const model = defineModel<TestAsset | undefined>()
const props = defineProps<{ slug: string; label: string }>()
const emit = defineEmits<{ busy: [value: boolean] }>()
const { t } = useI18n()
const text = ref(''),
  size = ref<number>(),
  loading = ref(false),
  editable = ref(false),
  error = ref('')
let generation = 0
onBeforeUnmount(() => {
  generation++
})
watch(
  () => model.value,
  async (asset) => {
    const run = ++generation
    error.value = ''
    text.value = ''
    editable.value = false
    size.value = undefined
    loading.value = false
    if (!asset || asset.text !== undefined) {
      const value = asset?.text ?? ''
      size.value = new TextEncoder().encode(value).byteLength
      editable.value = previewable(value)
      if (editable.value) text.value = value
      return
    }
    loading.value = true
    try {
      const result = await testdataWorkspaceApi.preview(
        props.slug,
        asset.fileId,
      )
      if (run !== generation) return
      size.value = result.size
      editable.value =
        result.size < 1024 &&
        result.editable &&
        typeof result.text === 'string' &&
        previewable(result.text)
      if (editable.value) text.value = result.text!
    } catch (cause) {
      if (run === generation) error.value = getApiErrorMessage(cause)
    } finally {
      if (run === generation) loading.value = false
    }
  },
  { immediate: true },
)
function edit(event: Event) {
  const target = event.target as HTMLTextAreaElement
  if (!previewable(target.value)) {
    target.value = text.value
    notify(t('testdataWorkspace.smallOnly'), 'error')
    return
  }
  text.value = target.value
  model.value = { text: text.value }
}
async function upload(event: Event) {
  const input = event.target as HTMLInputElement,
    file = input.files?.[0]
  if (!file) return
  emit('busy', true)
  try {
    const result = await fileApi.upload({
      category: 'testdata',
      problemSlug: props.slug,
      contentType: file.type || 'application/octet-stream',
      ...(await binaryContent(file)),
    })
    model.value = { fileId: result.id }
  } catch (cause) {
    notify(getApiErrorMessage(cause), 'error')
  } finally {
    input.value = ''
    emit('busy', false)
  }
}
</script>
<template>
  <div class="asset-editor">
    <strong>{{ label }}
      <small
        v-if="size !== undefined"
        class="muted"
      >{{ size }} B</small></strong>
    <p v-if="loading">
      {{ $t('common.loading') }}
    </p>
    <p
      v-else-if="error"
      role="alert"
    >
      {{ error }}
    </p>
    <textarea
      v-else-if="editable"
      :value="text"
      rows="8"
      spellcheck="false"
      :aria-label="label"
      @input="edit"
    />
    <p
      v-else
      class="muted"
    >
      {{ $t('testdataWorkspace.smallOnly') }}
    </p>
    <label>{{ $t('testdataWorkspace.replaceFile')
    }}<input
      type="file"
      @change="upload"
    ></label>
    <details v-if="model?.fileId">
      <summary>{{ $t('files.policy') }}</summary>
      <TestdataFilePolicy
        :key="model.fileId"
        :file-id="model.fileId"
      />
    </details>
  </div>
</template>
<style scoped>
.asset-editor {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}
textarea {
  font-family: monospace;
  white-space: pre;
  tab-size: 4;
  overflow: auto;
}
</style>
