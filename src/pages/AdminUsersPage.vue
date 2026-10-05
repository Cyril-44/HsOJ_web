<script setup lang="ts">
import { useNotificationMessage } from '../shared/notifications/notifications'
import { computed, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { siteAdminApi } from '../features/admin/api'
import type { AdminUserRow, SiteAdminUser } from '../features/admin/types'
import { useAuthStore } from '../features/auth/stores/auth'
import { getApiErrorMessage } from '../shared/api/http'
import { useDomain } from '../shared/domain/useDomain'
import AdminTabs from '../features/admin/components/AdminTabs.vue'
import UserPermissionManagement from '../features/admin/components/UserPermissionManagement.vue'
import PaginationBar from '../shared/components/PaginationBar.vue'
import { useDebouncedSearch } from '../shared/composables/useDebouncedSearch'

/**
 * 管理后台 · 站点用户管理（/admin/users）：
 * - 筛选：关键词（邮箱/昵称）、角色、启用状态；
 * - 操作：调整角色 或 封禁/解封——每次只能改其一，原因必填，
 *   写操作走 reCAPTCHA v3 静默验证；
 * - 封禁立即踢下线；管理员不能修改自己的账号（按钮禁用 + 提示）。
 */
const { t } = useI18n()
const auth = useAuthStore()

const users = ref<SiteAdminUser[]>([])
const isLoading = ref(false)
const errorMessage = useNotificationMessage('error')
const actionMessage = useNotificationMessage('success')

/* --------------------------- 读取（静默 v3，服务端搜索 + 分页） --------------------------- */

const keyword = ref('')
const roleFilter = ref<'all' | 'user' | 'moderator' | 'admin'>('all')
const activeFilter = ref<'all' | 'active' | 'suspended'>('all')
const page = ref(1)
const pageSize = 50
const total = ref(0)
const pages = computed(() => Math.max(1, Math.ceil(total.value / pageSize)))

useDebouncedSearch(keyword, 300, () => {
  page.value = 1
  void load()
})
watch([roleFilter, activeFilter], () => {
  page.value = 1
  void load()
})
watch(page, () => void load())

async function load() {
  if (isLoading.value) return
  isLoading.value = true
  errorMessage.value = ''
  try {
    const result = await siteAdminApi.users({
      q: keyword.value.trim() || undefined,
      role: roleFilter.value === 'all' ? undefined : roleFilter.value,
      active:
        activeFilter.value === 'all'
          ? undefined
          : activeFilter.value === 'active',
      page: page.value,
      pageSize,
    })
    users.value = result.items
    total.value = result.total
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    isLoading.value = false
  }
}

/* ------------------------------ 修改弹窗 ------------------------------ */

const dialog = ref<{
  user: SiteAdminUser
  kind: 'role' | 'isActive'
  nextRole?: 'user' | 'moderator' | 'admin'
  nextActive?: boolean
} | null>(null)
const reason = ref('')
const isSubmitting = ref(false)
const dialogError = useNotificationMessage('error')

const isSelf = (user: SiteAdminUser) => user.id === auth.user?.id

function changeRole(
  user: SiteAdminUser,
  nextRole: 'user' | 'moderator' | 'admin',
) {
  if (isSelf(user) || nextRole === user.role) return
  dialog.value = { user, kind: 'role', nextRole }
  reason.value = ''
  dialogError.value = ''
}

function toggleActive(user: SiteAdminUser) {
  if (isSelf(user)) return
  dialog.value = { user, kind: 'isActive', nextActive: !user.isActive }
  reason.value = ''
  dialogError.value = ''
}

const canSubmit = computed(
  () => !isSubmitting.value && reason.value.trim().length > 0,
)

async function submitPatch() {
  if (!dialog.value || !canSubmit.value) return
  isSubmitting.value = true
  dialogError.value = ''
  try {
    const payload =
      dialog.value.kind === 'role'
        ? { role: dialog.value.nextRole, reason: reason.value.trim() }
        : { isActive: dialog.value.nextActive, reason: reason.value.trim() }
    const updated = await siteAdminApi.patchUser(dialog.value.user.id, payload)
    const index = users.value.findIndex((item) => item.id === updated.id)
    if (index >= 0) users.value[index] = updated
    actionMessage.value =
      dialog.value.kind === 'role'
        ? t('adminUsers.roleUpdated', { name: updated.displayName })
        : updated.isActive
          ? t('adminUsers.activated', { name: updated.displayName })
          : t('adminUsers.suspended', { name: updated.displayName })
    dialog.value = null
  } catch (error: unknown) {
    dialogError.value = getApiErrorMessage(error)
  } finally {
    isSubmitting.value = false
  }
}

function roleTagClass(role: SiteAdminUser['role']): string {
  return `admin-role admin-role--${role}`
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleString()
}

/* ---------------- 权限管理（原 /admin/permissions 并入） ---------------- */

const { domainId, role } = useDomain()

/** 站点角色 → 域角色展示（管理组件只认识域角色集合）。 */
function siteRoleToDomainRole(site: SiteAdminUser['role']) {
  if (site === 'admin') return 'super_admin' as const
  if (site === 'moderator') return 'admin' as const
  return 'member' as const
}

/** 权限面板与用户目录共用同一份列表/筛选（全域 domainId=0）。 */
const permissionRows = computed<AdminUserRow[]>(() =>
  users.value.map((user) => ({
    userId: user.id,
    displayName: user.displayName || user.email,
    role: siteRoleToDomainRole(user.role),
    joinedAt: user.createdAt,
    allowPermissions: [],
    denyPermissions: [],
  })),
)

function reloadPermissions() {
  void load()
}

onMounted(() => {
  // 列表由请求层自动获取静默 v3 token。
  void load()
})
</script>

<template>
  <section class="page admin-users">
    <div class="page-heading">
      <div>
        <p class="eyebrow">
          {{ $t('nav.admin') }}
        </p>
        <h1>{{ $t('adminUsers.title') }}</h1>
      </div>
    </div>

    <AdminTabs />

    <!-- 筛选 -->
    <form
      class="filter-bar card"
      @submit.prevent="load"
    >
      <label>
        {{ $t('common.search') }}
        <input
          v-model="keyword"
          type="search"
          maxlength="128"
          :placeholder="$t('adminUsers.searchPlaceholder')"
        >
      </label>
      <label>
        {{ $t('permissions.column.role') }}
        <select v-model="roleFilter">
          <option value="all">{{ $t('permissions.filter.allRoles') }}</option>
          <option value="user">user</option>
          <option value="moderator">moderator</option>
          <option value="admin">admin</option>
        </select>
      </label>
      <label>
        {{ $t('adminUsers.status') }}
        <select v-model="activeFilter">
          <option value="all">
            {{ $t('permissions.filter.allStatuses') }}
          </option>
          <option value="active">{{ $t('adminUsers.active') }}</option>
          <option value="suspended">{{ $t('adminUsers.suspendedTag') }}</option>
        </select>
      </label>
      <button
        class="secondary"
        type="submit"
        :disabled="isLoading"
      >
        {{ $t('common.search') }}
      </button>
    </form>

    <p class="muted admin-users-total">
      {{ $t('pagination.summary', { total, page, pages }) }}
    </p>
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
      v-else
      class="card data-table"
    >
      <div class="data-row data-head admin-user-grid">
        <span>{{ $t('adminUsers.user') }}</span>
        <span>{{ $t('permissions.column.role') }}</span>
        <span>{{ $t('adminUsers.status') }}</span>
        <span>{{ $t('problem.createdAt') }}</span>
        <span>{{ $t('common.actions') }}</span>
      </div>
      <div
        v-for="user in users"
        :key="user.id"
        class="data-row admin-user-grid"
      >
        <span class="admin-user-cell">
          <strong>{{ user.displayName }}</strong>
          <span class="muted">{{ user.email }}</span>
        </span>
        <span
          class="admin-role"
          :class="roleTagClass(user.role)"
        >{{
          user.role
        }}</span>
        <span>
          <span :class="user.isActive ? 'admin-active' : 'admin-suspended'">
            {{
              user.isActive
                ? $t('adminUsers.active')
                : $t('adminUsers.suspendedTag')
            }}
          </span>
        </span>
        <span>{{ formatTime(user.createdAt) }}</span>
        <span
          class="admin-user-actions"
          :title="isSelf(user) ? $t('adminUsers.cannotModifySelf') : ''"
        >
          <select
            :value="user.role"
            :disabled="isSelf(user)"
            @change="
              changeRole(
                user,
                ($event.target as HTMLSelectElement).value as
                  'user' | 'moderator' | 'admin',
              )
            "
          >
            <option value="user">user</option>
            <option value="moderator">moderator</option>
            <option value="admin">admin</option>
          </select>
          <button
            class="secondary-action"
            type="button"
            :disabled="isSelf(user)"
            @click="toggleActive(user)"
          >
            {{
              user.isActive
                ? $t('adminUsers.suspend')
                : $t('adminUsers.activate')
            }}
          </button>
        </span>
      </div>
    </div>

    <!-- 权限管理（原 /admin/permissions 并入；全域 domainId=0） -->
    <section class="admin-users-permissions">
      <h2>{{ $t('permissions.panelTitle') }}</h2>
      <UserPermissionManagement
        :domain-id="domainId"
        :users="permissionRows"
        :current-role="role"
        :current-user-id="auth.user?.id ?? ''"
        @applied="reloadPermissions"
      />
    </section>

    <!-- 修改弹窗：role / isActive 二选一 + 原因（请求层静默 v3） -->
    <div
      v-if="dialog"
      class="admin-dialog-overlay"
      @click.self="dialog = null"
    >
      <div class="card admin-dialog">
        <h2>
          {{
            dialog.kind === 'role'
              ? $t('adminUsers.changeRole', { role: dialog.nextRole })
              : dialog.nextActive
                ? $t('adminUsers.activate')
                : $t('adminUsers.suspend')
          }}
          · {{ dialog.user.displayName }}
        </h2>
        <p class="muted">
          {{
            dialog.kind === 'isActive' && dialog.nextActive === false
              ? $t('adminUsers.suspendHint')
              : ''
          }}
        </p>
        <label class="admin-reason">
          {{ $t('permissions.dialog.reason') }}
          <textarea
            v-model="reason"
            rows="2"
            maxlength="2048"
          />
        </label>

        <div class="button-row">
          <button
            class="primary"
            type="button"
            :disabled="!canSubmit"
            @click="submitPatch"
          >
            {{ $t('common.confirm') }}
          </button>
          <button
            class="secondary"
            type="button"
            @click="dialog = null"
          >
            {{ $t('common.cancel') }}
          </button>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.admin-users-permissions {
  margin-top: 20px;
}
.admin-users-permissions h2 {
  margin-bottom: 12px;
}
.admin-users {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.admin-user-grid {
  grid-template-columns: minmax(200px, 1.4fr) 110px 90px 170px minmax(
      240px,
      auto
    );
}

.admin-user-cell {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 13px;
}

.admin-role {
  font-size: 12px;
  font-weight: 600;
}

.admin-role--admin {
  color: #e5484d;
}

.admin-role--moderator {
  color: #4c6ef5;
}

.admin-active {
  color: #2f9e6e;
  font-weight: 600;
}

.admin-suspended {
  color: #e5484d;
  font-weight: 600;
}

.admin-user-actions {
  display: inline-flex;
  gap: 8px;
  align-items: center;
}

.admin-dialog-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.4);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 60;
  padding: 16px;
}

.admin-dialog {
  width: min(480px, 100%);
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.admin-reason {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 14px;
}
</style>
