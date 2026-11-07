<script setup lang="ts"></script>

<template>
  <section class="directory-panel">
    <div class="directory-panel__filters"><slot name="filters" /></div>
    <div class="directory-panel__body">
      <slot />
    </div>
  </section>
</template>

<style scoped>
.directory-panel {
  min-width: 0;
  overflow: hidden;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface);
  box-shadow: var(--shadow-sm, none);
}
.directory-panel__body {
  min-width: 0;
  border-top: 1px solid var(--border);
}
.directory-panel__filters {
  padding: 14px 16px;
}
.directory-panel__filters :deep(.search-panel) {
  padding: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  box-shadow: none;
}
.directory-panel__body > :deep(.card) {
  margin: 0;
  border: 0;
  border-radius: 0;
  box-shadow: none;
}
.directory-panel__body > :deep(.status-card) {
  border: 0;
}
@media (max-width: 480px) {
  .directory-panel__filters {
    padding: 12px;
  }
}
</style>
