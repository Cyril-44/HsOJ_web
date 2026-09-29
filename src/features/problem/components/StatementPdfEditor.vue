<script setup lang="ts">
import FileUploadField from '../../file/FileUploadField.vue'
import StatementPdf from './StatementPdf.vue'
const model = defineModel<string>({ default: '' })
</script>
<template>
  <div class="stack">
    <FileUploadField
      category="assets"
      accept="application/pdf,.pdf"
      name="statement.pdf"
      content-type="application/pdf"
      :button-label="$t('statement.uploadPdf')"
      @uploaded="(file) => (model = file.id)"
    />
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
