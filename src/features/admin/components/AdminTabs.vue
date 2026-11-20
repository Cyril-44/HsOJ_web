<template>
  <nav
    class="tabs admin-tabs"
    :aria-label="$t('adminTabs.label')"
  >
    <RouterLink to="/admin" active-class="" exact-active-class="router-link-active">
      {{ $t('adminTabs.platform') }}
    </RouterLink>
    <RouterLink to="/admin/recaptcha">
      {{
        $t('adminRecaptcha.title')
      }}
    </RouterLink>
    <RouterLink to="/admin/file-import-domains">
      {{ $t('adminImportDomains.title') }}
    </RouterLink>
    <RouterLink to="/admin/users">
      {{ $t('adminTabs.users') }}
    </RouterLink>
    <RouterLink to="/admin/submissions">
      {{ $t('adminTabs.submissions') }}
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
