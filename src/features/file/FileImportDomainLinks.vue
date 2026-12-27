<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { fileApi } from './api'

defineProps<{ feedback?: boolean }>()
const domains = ref<string[]>()
const failed = ref(false)
onMounted(async () => {
  try {
    domains.value = await fileApi.importDomains()
  } catch {
    failed.value = true
  }
})
</script>

<template>
  <div
    v-if="domains?.length || feedback"
    class="file-import-domain-links"
  >
    <span v-if="failed">{{ $t('common.requestFailed') }}</span>
    <span v-else-if="!domains">{{ $t('common.loading') }}</span>
    <span v-else-if="!domains.length">{{ $t('common.empty') }}</span>
    <a
      v-for="domain in domains"
      :key="domain"
      :href="`https://${domain}/`"
      target="_blank"
      rel="noopener noreferrer"
    >{{ domain }} ↗</a>
  </div>
</template>

<style scoped>
.file-import-domain-links {
  display: flex;
  flex-wrap: wrap;
  gap: 0.35rem 0.75rem;
}
</style>
