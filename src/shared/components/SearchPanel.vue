<script setup lang="ts">
defineProps<{
  /** Use inside an existing card while keeping this component's form boundary. */
  embedded?: boolean
}>()

const emit = defineEmits<{ submit: [] }>()
</script>

<template>
  <form
    class="filter-bar card search-panel"
    :class="{ 'search-panel--embedded': embedded }"
    @submit.prevent="emit('submit')"
  >
    <div v-if="$slots.above" class="search-panel__above">
      <slot name="above" />
    </div>
    <div class="search-row">
      <slot name="search" />
    </div>
    <div v-if="$slots.below" class="additional-filters">
      <slot name="below" />
    </div>
  </form>
</template>

<style scoped>
.search-panel {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 10px;
  min-width: 0;
  margin-top: 0;
  padding: 14px 16px;
  border-radius: 6px;
  box-shadow: none;
}
.search-panel--embedded {
  padding: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  box-shadow: none;
}
.search-panel__above {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 18px;
  min-width: 0;
}
.search-row {
  display: flex;
  min-width: 0;
}
.search-row :deep(> input[type='search']) {
  flex: 1;
  width: 0;
  min-width: 0;
  height: 36px;
  padding: 7px 12px;
  border-radius: 4px 0 0 4px;
  font: inherit;
  font-size: 0.875rem;
}
.search-row :deep(> input[type='search']:focus-visible) {
  position: relative;
  outline: 2px solid var(--primary);
  outline-offset: -2px;
}
.search-row :deep(> button) {
  flex: none;
  min-width: 80px;
  height: 36px;
  padding: 7px 18px;
  border-radius: 0 4px 4px 0;
}
.additional-filters {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 18px;
  min-width: 0;
}
.search-panel__above > :deep(label),
.additional-filters > :deep(label) {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  color: var(--muted);
  font-size: 0.8125rem;
  font-weight: 600;
}
.search-panel__above > :deep(label > span),
.additional-filters > :deep(label > span) {
  flex: none;
  color: var(--muted);
  font-size: 0.8125rem;
  font-weight: 600;
}
.search-panel__above :deep(input:not([type='search']):not([type='checkbox']):not([type='radio'])),
.additional-filters :deep(input:not([type='search']):not([type='checkbox']):not([type='radio'])) {
  height: 30px;
  padding: 4px 8px;
  border-radius: 4px;
  font: inherit;
  font-size: 0.8125rem;
}
.search-panel__above :deep(select),
.additional-filters :deep(select) {
  height: 30px;
  padding: 4px 8px;
  border-radius: 4px;
  font: inherit;
  font-size: 0.8125rem;
  width: auto;
  min-width: 120px;
}
.additional-filters :deep(input[type='search']) {
  width: min(250px, 100%);
  min-width: 0;
  height: 30px;
  padding: 4px 8px;
  border-radius: 4px;
  font: inherit;
  font-size: 0.8125rem;
}
@media (max-width: 480px) {
  .search-panel:not(.search-panel--embedded) {
    padding: 12px;
  }
  .additional-filters {
    gap: 8px 12px;
  }
  .search-panel__above {
    gap: 8px 12px;
  }
}
</style>
