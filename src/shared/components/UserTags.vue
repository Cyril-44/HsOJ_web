<script setup lang="ts">
import { computed } from 'vue'

const props = withDefaults(
  defineProps<{
    tags?: readonly string[]
    compact?: boolean
  }>(),
  {
    tags: () => [],
    compact: false,
  },
)

const normalizedTags = computed(() =>
  (props.tags ?? []).map((tag) => tag.trim()).filter(Boolean),
)
</script>

<template>
  <span
    v-if="normalizedTags.length"
    class="user-tags"
    :class="{ compact }"
  >
    <span
      v-for="tag in normalizedTags"
      :key="tag"
      class="user-badge user-custom-tag"
    >
      {{ tag }}
    </span>
  </span>
</template>

<style scoped>
.user-tags {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  vertical-align: middle;
}

.user-badge {
  display: inline-flex;
  align-items: center;
  height: 20px;
  padding: 0 7px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  line-height: 1;
  letter-spacing: 0.01em;
  white-space: nowrap;
  border: 1px solid transparent;
}

.user-tags.compact .user-badge {
  height: 18px;
  padding: 0 6px;
  font-size: 10.5px;
}

.user-custom-tag {
  color: var(--ink-muted, #4b5563);
  background: color-mix(in srgb, var(--ink, #111827) 6%, transparent);
  border-color: color-mix(in srgb, var(--ink, #111827) 14%, transparent);
}

:root[data-theme='dark'] .user-custom-tag {
  color: #d1d5db;
  background: rgba(255, 255, 255, 0.08);
  border-color: rgba(255, 255, 255, 0.16);
}

@media (prefers-color-scheme: dark) {
  :root:not([data-theme='light']) .user-custom-tag {
    color: #d1d5db;
    background: rgba(255, 255, 255, 0.08);
    border-color: rgba(255, 255, 255, 0.16);
  }
}
</style>
