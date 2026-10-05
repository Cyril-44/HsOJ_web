<script setup lang="ts">
import { useNotificationMessage } from '../shared/notifications/notifications'
import { computed, onMounted, ref, watch } from 'vue'
import UserPermissionManagement from '../features/admin/components/UserPermissionManagement.vue'
import type { AdminUserRow } from '../features/admin/types'
import { useAuthStore } from '../features/auth/stores/auth'
import { domainUsersApi } from '../features/auth/api'
import { useDomain } from '../shared/domain/useDomain'
import { getApiErrorMessage } from '../shared/api/http'
import AdminTabs from '../features/admin/components/AdminTabs.vue'
import PaginationBar from '../shared/components/PaginationBar.vue'
import { useDebouncedSearch } from '../shared/composables/useDebouncedSearch'

/**
 * 后台「用户权限集中管理」页面：承载 UserPermissionManagement。
 *
 * 数据源 = GET /domains/{domainId}/users（q 服务端搜索 + offset 分页）；
 * 搜索防抖 300ms，翻页直接请求；权限矩阵等批量操作完成后仅刷新当前页。
 */
const auth = useAuthStore()
const { domainId, isGlobal, profile, role } = useDomain()

const rows = ref<AdminUserRow[]>([])
const isLoading = ref(true)
const errorMessage = useNotificationMessage('error')
const keyword = ref('')
const page = ref(1)
const pageSize = 50
const total = ref(0)
const pages = computed(() => Math.max(1, Math.ceil(total.value / pageSize)))

const currentRole = computed(() => role.value)

async function loadUsers() {
  isLoading.value = true
  errorMessage.value = ''
  rows.value = []
  try {
    const teamProfile = profile.value
    const result = await domainUsersApi.list(domainId.value, {
      q: keyword.value.trim() || undefined,
      page: page.value,
      pageSize,
    })
    rows.value = result.items.map((user) => ({
      userId: user.userId,
      displayName: user.displayName || user.userId.slice(0, 8),
      role: (user.role || 'member') as AdminUserRow['role'],
      joinedAt: teamProfile?.createdAt,
      allowPermissions: [],
      denyPermissions: [],
    }))
    total.value = result.total
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    isLoading.value = false
  }
}

useDebouncedSearch(keyword, 300, () => {
  page.value = 1
  void loadUsers()
})
watch(page, () => void loadUsers())
watch(domainId, () => {
  page.value = 1
  void loadUsers()
})
onMounted(loadUsers)
</script>

<template>
  <section class="page">
    <div class="page-heading">
      <div>
        <p class="eyebrow">
          {{ isGlobal ? $t('domain.global') : $t('domain.team')
          }}{{ profile ? ` · ${profile.name}` : '' }}
        </p>
        <h1>{{ $t('permissions.panelTitle') }}</h1>
      </div>
      <button
        class="secondary"
        type="button"
        @click="loadUsers"
      >
        {{ $t('common.retry') }}
      </button>
    </div>

    <AdminTabs v-if="isGlobal" />

    <form
      class="card permissions-search"
      @submit.prevent="loadUsers"
    >
      <label>
        {{ $t('common.search') }}
        <input
          v-model="keyword"
          type="search"
          maxlength="128"
          :placeholder="$t('userPicker.searchPlaceholder')"
        >
      </label>
      <span class="muted">
        {{ $t('pagination.summary', { total, page, pages }) }}
      </span>
    </form>
    <PaginationBar
      v-model:page="page"
      :pages="pages"
      :total="total"
    />

    <div
      v-if="isLoading"
      class="card status-card"
    >
      {{ $t('common.loading') }}
    </div>
    <div
      v-else-if="errorMessage"
      class="card status-card"
    >
      <p role="alert">
        {{ errorMessage }}
      </p>
      <button
        class="primary"
        type="button"
        @click="loadUsers"
      >
        {{ $t('common.retry') }}
      </button>
    </div>

    <UserPermissionManagement
      v-else-if="!errorMessage"
      :domain-id="domainId"
      :users="rows"
      :current-role="currentRole"
      :current-user-id="auth.user?.id ?? ''"
      @applied="loadUsers"
    />
  </section>
</template>

<style scoped>
.permissions-search {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 12px;
}
.permissions-search label {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  flex: 1;
  min-width: 240px;
}
</style>
