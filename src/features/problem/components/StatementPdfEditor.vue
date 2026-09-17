<script setup lang="ts">
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { binaryContent, fileApi } from '../../file/api'
import { notify } from '../../../shared/notifications/notifications'
import { getApiErrorMessage } from '../../../shared/api/http'
import StatementPdf from './StatementPdf.vue'
const model = defineModel<string>({ default: '' })
const { t } = useI18n()
const uploading = ref(false)
async function upload(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  uploading.value = true
  try {
    if (
      !file.name.toLowerCase().endsWith('.pdf') ||
      (file.type && file.type !== 'application/pdf')
    )
      throw new Error(t('statement.pdfOnly'))
    const result = await fileApi.upload({
      category: 'assets',
      contentType: 'application/pdf',
      ...(await binaryContent(file)),
    })
    model.value = result.id
  } catch (error) {
    notify(getApiErrorMessage(error), 'error')
  } finally {
    uploading.value = false
    input.value = ''
  }
}
</script>
<template>
  <div class="stack">
    <label>{{ $t('statement.uploadPdf')
    }}<input
      type="file"
      accept="application/pdf,.pdf"
      :disabled="uploading"
      @change="upload"
    ></label>
    <p v-if="uploading">
      {{ $t('common.loading') }}
    </p>
    <label>{{ $t('statement.pdfId') }}<input
      v-model="model"
      placeholder="UUID"
    ></label>
    <StatementPdf
      v-if="model"
      :file-id="model"
    />
  </div>
</template>
