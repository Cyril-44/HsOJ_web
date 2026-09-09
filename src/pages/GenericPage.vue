<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import MarkdownRenderer from '../shared/components/MarkdownRenderer.vue'
const route = useRoute()
const title = computed(() => String(route.meta.title ?? 'common.appName'))
const demoMarkdown = '# HsOJ\n\n欢迎来到算法学习平台。支持公式 $a^2+b^2=c^2$。'
</script>
<template>
  <section class="page">
    <div class="page-heading">
      <h1>{{ $t(title) }}</h1>
      <button class="primary">
        {{ $t('common.create') }}
      </button>
    </div>
    <div class="card">
      <p>{{ $t('common.empty') }}</p>
      <MarkdownRenderer
        v-if="route.path.includes('problems')"
        :source="demoMarkdown"
      />
    </div>
  </section>
</template>
