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
    <RouterLink to="/admin/problems/trash">
      {{ $t('adminTabs.trash') }}
    </RouterLink>
  </nav>
</template>

<style scoped>
.admin-tabs {
  margin-top: 0;
  padding-bottom: 4px;
  border-bottom: 1px solid var(--border);
}
.admin-tabs a {
  padding: 8px 16px;
  border: 1px solid transparent;
  border-radius: var(--button-radius);
  color: var(--muted);
  font-weight: 700;
  text-decoration: none;
}
.admin-tabs a:hover {
  background: var(--primary-soft);
  color: var(--primary);
}
.admin-tabs a.router-link-exact-active {
  border-color: var(--primary);
  background: var(--primary);
  color: white;
}
</style>
