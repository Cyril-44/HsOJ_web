<template>
  <nav
    class="tabs admin-tabs"
    :aria-label="$t('adminTabs.label')"
  >
    <RouterLink v-if="isAdmin" to="/admin" active-class="" exact-active-class="router-link-active">
      {{ $t('adminTabs.platform') }}
    </RouterLink>
    <RouterLink v-if="isAdmin || has('recaptcha')" to="/admin/recaptcha">
      {{
        $t('adminRecaptcha.title')
      }}
    </RouterLink>
    <RouterLink v-if="isAdmin" to="/admin/file-import-domains">
      {{ $t('adminImportDomains.title') }}
    </RouterLink>
    <RouterLink v-if="isAdmin || has('users')" to="/admin/users">
      {{ $t('adminTabs.users') }}
    </RouterLink>
    <RouterLink v-if="isAdmin || has('submissions')" to="/admin/submissions">
      {{ $t('adminTabs.submissions') }}
    </RouterLink>
    <RouterLink v-if="isAdmin" to="/admin/judge">
      {{ $t('adminTabs.judge') }}
    </RouterLink>
    <RouterLink v-if="isAdmin || has('logs')" to="/admin/logs">
      {{ $t('adminTabs.logs') }}
    </RouterLink>
    <RouterLink v-if="isAdmin || has('translate')" to="/admin/translate">
      {{ $t('adminTabs.translate') }}
    </RouterLink>
    <RouterLink v-if="isAdmin || has('problemBanks')" to="/admin/problem-banks">
      {{ $t('adminBanks.title') }}
    </RouterLink>
    <RouterLink v-if="isAdmin || has('trash')" to="/admin/problems/trash">
      {{ $t('adminTabs.trash') }}
    </RouterLink>
  </nav>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useAuthStore } from '../../auth/stores/auth'
import { ADMIN_CAPABILITIES, hasAdminCapability } from '../capabilities'
const auth = useAuthStore()
const isAdmin = computed(() => auth.user?.role === 'admin' && auth.user.isActive !== false)
const keys = { logs: ADMIN_CAPABILITIES.logs, submissions: ADMIN_CAPABILITIES.submissions, trash: ADMIN_CAPABILITIES.trash, users: ADMIN_CAPABILITIES.users, recaptcha: ADMIN_CAPABILITIES.recaptcha, translate: ADMIN_CAPABILITIES.translate, problemBanks: ADMIN_CAPABILITIES.problemBanks } as const
function has(key: keyof typeof keys) { return hasAdminCapability(auth.user, keys[key]) }
</script>
