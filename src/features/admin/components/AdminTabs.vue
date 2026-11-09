<template>
  <nav
    class="tabs admin-tabs"
    :aria-label="$t('adminTabs.label')"
  >
    <RouterLink to="/admin">
      {{ $t('adminTabs.platform') }}
    </RouterLink>
    <RouterLink to="/admin/recaptcha">
      {{
        $t('adminRecaptcha.title')
      }}
    </RouterLink>
    <RouterLink to="/admin/users">
      {{ $t('adminTabs.users') }}
    </RouterLink>
    <RouterLink to="/admin/logs">
      {{ $t('adminTabs.logs') }}
    </RouterLink>
    <RouterLink to="/admin/translate">
      {{ $t('adminTabs.translate') }}
    </RouterLink>
    <RouterLink to="/admin/problem-banks">
      {{ $t('adminBanks.title') }}
    </RouterLink>
    <RouterLink to="/admin/problems/trash">
      {{ $t('adminTabs.trash') }}
    </RouterLink>
  </nav>
</template>

<style scoped>
.admin-tabs {
  min-width: 0;
  margin: 0 0 14px;
  padding: 0 0 8px;
  border-bottom: 1px solid var(--border);
  overflow-x: auto;
  flex-wrap: nowrap;
  scrollbar-width: thin;
}
.admin-tabs a {
  flex: 0 0 auto;
  padding: 8px 12px;
  border: 0;
  border-bottom: 2px solid transparent;
  border-radius: 0;
  color: var(--muted);
  font-weight: 700;
  text-decoration: none;
}
.admin-tabs a:hover {
  background: var(--primary-soft);
  color: var(--primary);
}
.admin-tabs a.router-link-exact-active {
  border-bottom-color: var(--primary);
  background: transparent;
  color: var(--primary);
}
</style>
