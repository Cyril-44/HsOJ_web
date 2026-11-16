<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { fileApi } from './api'

const domains = ref<string[]>([])
onMounted(async () => {
  try {
    domains.value = await fileApi.importDomains()
  } catch {
    domains.value = []
  }
})
</script>

<template>
  <div
    v-if="domains.length"
    class="file-import-domain-links"
  >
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
