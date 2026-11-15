<script setup lang="ts">
import { useNotificationMessage } from '../shared/notifications/notifications'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import UserPermissionManagement from '../features/admin/components/UserPermissionManagement.vue'
import type { AdminUserRow } from '../features/admin/types'
import { useAuthStore } from '../features/auth/stores/auth'
import { teamApi } from '../features/team/api'
import { useDomain } from '../shared/domain/useDomain'
import { getApiErrorMessage } from '../shared/api/http'
import AdminTabs from '../features/admin/components/AdminTabs.vue'
import PaginationBar from '../shared/components/PaginationBar.vue'
import SearchPanel from '../shared/components/SearchPanel.vue'
import { useDebouncedSearch } from '../shared/composables/useDebouncedSearch'

/**
 * 后台「用户权限集中管理」页面：承载 UserPermissionManagement。
 *
 * 数据源 = GET /teams/{teamId}/members（q 服务端搜索 + offset 分页）；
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

const currentRole = computed(() =>
  auth.user?.role === 'admin' ? ('owner' as const) : role.value,
)
let loadGeneration = 0

async function loadUsers() {
  const run = ++loadGeneration
  const requestedDomain = domainId.value
  const requestedPage = page.value
  const teamProfile = profile.value
  isLoading.value = true
  errorMessage.value = ''
  rows.value = []
  try {
    const result = await teamApi.members(requestedDomain, {
      q: keyword.value.trim() || undefined,
      page: requestedPage,
      pageSize,
    })
    if (run !== loadGeneration || requestedDomain !== domainId.value) return
    rows.value = result.items.map((user) => ({
      userId: user.userId,
      displayName: user.displayName || user.userId.slice(0, 8),
      role: (user.role || 'member') as AdminUserRow['role'],
      joinedAt: teamProfile?.createdAt,
      allowPermissions: user.allowPermissions ?? [],
      denyPermissions: user.denyPermissions ?? [],
      defaultPermissions: user.defaultPermissions,
      isActive: user.isActive,
    }))
    total.value = result.total
  } catch (error: unknown) {
    if (run === loadGeneration && requestedDomain === domainId.value)
      errorMessage.value = getApiErrorMessage(error)
  } finally {
    if (run === loadGeneration) isLoading.value = false
  }
}

function search() {
  if (page.value !== 1) page.value = 1
  else void loadUsers()
}
const searchDebounce = useDebouncedSearch(keyword, 300, search)
function submitSearch() {
  searchDebounce.cancel()
  search()
}
function retry() {
  searchDebounce.cancel()
  void loadUsers()
}
watch(page, () => {
  searchDebounce.cancel()
  void loadUsers()
})
watch(domainId, () => {
  searchDebounce.cancel()
  if (page.value !== 1) page.value = 1
  else void loadUsers()
})
onMounted(loadUsers)
onBeforeUnmount(() => loadGeneration++)

function refreshUsers() {
  searchDebounce.cancel()
  void loadUsers()
}
</script>

<template>
  <section class="page">
    <div class="page-heading">
      <div>
        <h1>{{ $t('permissions.panelTitle') }}</h1>
      </div>
      <button class="secondary" type="button" @click="retry">
        {{ $t('common.retry') }}
      </button>
    </div>

    <AdminTabs v-if="isGlobal" />

    <SearchPanel class="permissions-search" @submit="submitSearch">
      <template #search>
        <input
          v-model="keyword"
          type="search"
          maxlength="128"
          :placeholder="$t('userPicker.searchPlaceholder')"
          :aria-label="$t('common.search')"
        />
        <button type="submit" class="primary">
          {{ $t('common.search') }}
        </button>
      </template>
      <template #below>
        <span class="muted">
          {{ $t('pagination.summary', { total, page, pages }) }}
        </span>
      </template>
    </SearchPanel>
    <PaginationBar v-model:page="page" :pages="pages" :total="total" />

    <div v-if="isLoading" class="card status-card">
      {{ $t('common.loading') }}
    </div>
    <div v-else-if="errorMessage" class="card status-card">
      <p role="alert">
        {{ errorMessage }}
      </p>
      <button class="primary" type="button" @click="retry">
        {{ $t('common.retry') }}
      </button>
    </div>

    <UserPermissionManagement
      v-else-if="!errorMessage"
      :domain-id="domainId"
      :users="rows"
      :current-role="currentRole"
      :current-user-id="auth.user?.id ?? ''"
      @applied="refreshUsers"
    />
  </section>
</template>

<style scoped>
.permissions-search {
  width: 100%;
}
</style>
