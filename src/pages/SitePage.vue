<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { fetchSitePage, type SitePageSlug } from '../features/site-pages/api'
import MarkdownRenderer from '../shared/components/MarkdownRenderer.vue'
import { usePageTitle } from '../shared/navigation/usePageTitle'

const props = defineProps<{ page: SitePageSlug }>()
const { locale, t } = useI18n()
const pageSlug = computed(() => props.page)
const sitePage = ref<{ title: string; body: string } | null>(null)
const loading = ref(false)
const failed = ref(false)
let requestGeneration = 0
usePageTitle(() => sitePage.value?.title)

watch(
  [pageSlug, locale],
  async ([slug, currentLocale], _previous, onCleanup) => {
    const generation = ++requestGeneration
    const controller = new AbortController()
    onCleanup(() => controller.abort())
    sitePage.value = null
    failed.value = false
    if (!slug) return
    loading.value = true
    try {
      const content = await fetchSitePage(
        slug,
        currentLocale === 'zh-CN' ? 'zh-CN' : 'en-US',
        controller.signal,
      )
      if (generation === requestGeneration) sitePage.value = content
    } catch {
      if (generation === requestGeneration && !controller.signal.aborted)
        failed.value = true
    } finally {
      if (generation === requestGeneration) loading.value = false
    }
  },
  { immediate: true },
)
</script>

<template>
  <section class="site-page" aria-live="polite">
    <p v-if="loading" class="site-page-status" role="status">
      {{ t('sitePages.loading') }}
    </p>
    <div v-else-if="failed" class="site-page-status" role="alert">
      {{ t('sitePages.error') }}
    </div>
    <article v-else-if="sitePage" class="site-page-article">
      <h1>{{ sitePage.title }}</h1>
      <MarkdownRenderer :source="sitePage.body" />
    </article>
  </section>
</template>

<style scoped>
.site-page {
  width: min(100% - 32px, 900px);
  margin: 32px auto;
  padding: clamp(20px, 5vw, 40px);
  border: 1px solid var(--border, rgba(0, 0, 0, 0.08));
  border-radius: 12px;
  background: var(--surface, #fff);
  color: var(--text, inherit);
  overflow-wrap: anywhere;
}

.site-page-article h1 {
  margin: 0 0 24px;
  font-size: clamp(1.6rem, 4vw, 2.2rem);
  line-height: 1.25;
}

.site-page-status {
  margin: 0;
  color: var(--muted, #4b5563);
}

.site-page-article :deep(.markdown-body) {
  min-width: 0;
}
</style>
