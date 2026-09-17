<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { binaryContent, fileApi } from './api'
import TestdataFilePolicy from './TestdataFilePolicy.vue'
import { notify } from '../../shared/notifications/notifications'
import { getApiErrorMessage } from '../../shared/api/http'
const props = defineProps<{ problemSlug: string; fileIds: string[] }>()
const { t } = useI18n()
const uploaded = ref<string[]>([])
const busy = ref(false)
const files = computed(() => [
  ...new Set([...props.fileIds, ...uploaded.value]),
])
async function upload(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  busy.value = true
  try {
    const result = await fileApi.upload({
      category: 'testdata',
      problemSlug: props.problemSlug,
      contentType: file.type || 'application/octet-stream',
      ...(await binaryContent(file)),
    })
    uploaded.value.push(result.id)
    notify(t('files.uploadedReference', { id: result.id }), 'success')
  } catch (error) {
    notify(getApiErrorMessage(error), 'error')
  } finally {
    busy.value = false
    input.value = ''
  }
}
</script>
<template>
  <section class="stack-form">
    <h2>{{ t('files.testdataFiles') }}</h2>
    <label>{{ t('files.uploadTestdata')
    }}<input
      type="file"
      :disabled="busy"
      @change="upload"
    ></label>
    <p class="muted">
      {{ t('files.referenceHint') }}
    </p>
    <TestdataFilePolicy
      v-for="id in files"
      :key="id"
      :file-id="id"
    />
  </section>
</template>
