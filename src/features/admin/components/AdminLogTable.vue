<script setup lang="ts">
defineProps<{ label: string }>()
</script>

<template>
  <div class="admin-log-scroll" role="region" :aria-label="label" tabindex="0">
    <table class="admin-log-table">
      <thead>
        <tr>
          <slot name="head" />
        </tr>
      </thead>
      <tbody>
        <slot />
      </tbody>
    </table>
  </div>
</template>

<style scoped>
.admin-log-scroll {
  min-width: 0;
  overflow-x: auto;
}
.admin-log-table {
  width: 100%;
  min-width: 780px;
  border-collapse: collapse;
  font-size: 0.82rem;
  line-height: 1.4;
  text-align: left;
}
.admin-log-table :deep(th),
.admin-log-table :deep(td) {
  padding: 7px 10px;
  border-bottom: 1px solid var(--border);
  vertical-align: middle;
}
.admin-log-table :deep(th) {
  color: var(--muted);
  background: var(--surface-muted);
  font-size: 0.75rem;
  font-weight: 600;
  white-space: nowrap;
}
.admin-log-table :deep(tbody tr:hover) {
  background: var(--surface-muted);
}
.admin-log-table :deep(.log-time),
.admin-log-table :deep(.log-type),
.admin-log-table :deep(.log-actions) {
  width: 1%;
  white-space: nowrap;
}
.admin-log-table :deep(.log-actor) {
  width: 9rem;
  overflow-wrap: anywhere;
}
.admin-log-table :deep(.log-reason) {
  max-width: 24rem;
  overflow-wrap: anywhere;
}
.admin-log-table :deep(.log-summary) {
  min-width: 12rem;
  overflow-wrap: anywhere;
}
.admin-log-table :deep(.log-summary-main) {
  min-width: 0;
}
.admin-log-table :deep(.log-meta) {
  margin-top: 2px;
  font-size: 0.72rem;
  line-height: 1.35;
  overflow-wrap: anywhere;
}
.admin-log-table :deep(.log-target) {
  margin-left: 6px;
  font-size: 0.75rem;
}
</style>
