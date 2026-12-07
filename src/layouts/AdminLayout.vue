<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { useAuthStore } from '../features/auth/stores/auth'
import AdminTabs from '../features/admin/components/AdminTabs.vue'
import { adminCapabilityForRoute, hasAdminCapability } from '../features/admin/capabilities'

const auth = useAuthStore()
const route = useRoute()
const requiredCapability = computed(() =>
  adminCapabilityForRoute(route.path, route.meta.adminCapability),
)
const isAllowed = computed(() =>
  auth.user?.role === 'admin' && auth.user.isActive !== false ||
  !!requiredCapability.value && hasAdminCapability(auth.user, requiredCapability.value),
)
const denialKey = computed(() => {
  if (route.meta.adminContext === true) return 'submission.adminOnly'
  if (route.path === '/admin/problems/trash') return 'trash.adminOnly'
  if (route.path === '/admin/problem-banks') return 'adminBanks.adminOnly'
  return 'adminLogs.adminOnly'
})
</script>

<template>
  <section class="page admin-layout">
    <AdminTabs />
    <div class="card admin-content">
      <div v-if="!isAllowed" class="status-card" role="alert">
        {{ $t(denialKey) }}
      </div>
      <RouterView v-else />
    </div>
  </section>
</template>

<style scoped>
.admin-layout {
  width: 100%;
  min-width: 0;
}
.admin-content {
  min-width: 0;
  padding: 18px;
}
.admin-content :deep(.page) {
  width: 100%;
  margin: 0;
}
.admin-content :deep(.page > .card:not(.status-card)) {
  padding: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  box-shadow: none;
}
.admin-content :deep(.admin-logs-panel .log-tabs) {
  margin: 0;
  padding: 0;
}
.admin-content :deep(.admin-toolbar) {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px;
  margin: 0 0 14px;
}
@media (max-width: 640px) {
  .admin-content {
    padding: 12px;
  }
}
</style>
