<script setup lang="ts">
import FileUploadField from '../../file/FileUploadField.vue'
import StatementPdf from './StatementPdf.vue'
import type { AttachmentScope } from '../../../shared/files/attachment-scope'
const model = defineModel<string>({ default: '' })
defineProps<{ attachmentScope?: AttachmentScope }>()
</script>
<template>
  <div class="stack">
    <FileUploadField
      compact
      accept="application/pdf,.pdf"
      name="statement.pdf"
      content-type="application/pdf"
      :attachment-scope="attachmentScope"
      :button-label="$t('statement.uploadPdf')"
      @uploaded="(file) => (model = file.id)"
    />
    <label
      >{{ $t('statement.pdfId') }}<input v-model="model" placeholder="UUID"
    /></label>
    <StatementPdf
      v-if="model"
      :file-id="model"
      :attachment-scope="attachmentScope"
    />
  </div>
</template>
