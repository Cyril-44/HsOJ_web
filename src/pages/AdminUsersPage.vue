<script setup lang="ts">
import { useNotificationMessage } from '../shared/notifications/notifications'
import { computed, h, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import {
  NButton,
  NInput,
  NModal,
  NSelect,
  NTag,
  type DataTableColumns,
} from 'naive-ui'
import { useI18n } from 'vue-i18n'
import { siteAdminApi } from '../features/admin/api'
import type { AdminUserRow, SiteAdminUser } from '../features/admin/types'
import { useAuthStore } from '../features/auth/stores/auth'
import { getApiErrorMessage } from '../shared/api/http'
import { useDomain } from '../shared/domain/useDomain'
import AdminTabs from '../features/admin/components/AdminTabs.vue'
import UserPermissionManagement from '../features/admin/components/UserPermissionManagement.vue'
import PaginationBar from '../shared/components/PaginationBar.vue'
import SearchPanel from '../shared/components/SearchPanel.vue'
import { useDebouncedSearch } from '../shared/composables/useDebouncedSearch'

const { t } = useI18n()
const auth = useAuthStore()
const { domainId, role } = useDomain()
type SiteRole = SiteAdminUser['role']
const roleOptions = computed(() => [
  { value: 'user', label: t('adminUsers.roles.user') },
  { value: 'moderator', label: t('adminUsers.roles.moderator') },
  { value: 'admin', label: t('adminUsers.roles.admin') },
])
const users = ref<SiteAdminUser[]>([])
const usersById = computed(
  () => new Map(users.value.map((user) => [user.id, user])),
)
const isLoading = ref(false)
const errorMessage = useNotificationMessage('error')
const actionMessage = useNotificationMessage('success')
const keyword = ref('')
const roleFilter = ref<SiteRole | 'all'>('all')
const activeFilter = ref<'all' | 'active' | 'suspended'>('all')
const page = ref(1)
const pageSize = 50
const total = ref(0)
const pages = computed(() => Math.max(1, Math.ceil(total.value / pageSize)))
let requestVersion = 0
let requestController: AbortController | undefined

function search() {
  if (page.value !== 1) page.value = 1
  else void load()
}
const searchDebounce = useDebouncedSearch(keyword, 300, search)
function submitSearch() {
  searchDebounce.cancel()
  search()
}
function refreshUsers() {
  searchDebounce.cancel()
  void load()
}
watch([roleFilter, activeFilter], submitSearch)
watch(page, () => {
  searchDebounce.cancel()
  void load()
})
onMounted(load)
onBeforeUnmount(() => requestController?.abort())

// A new search supersedes the previous request, including searches made while loading.
async function load() {
  requestController?.abort()
  const controller = new AbortController()
  requestController = controller
  const version = ++requestVersion
  isLoading.value = true
  errorMessage.value = ''
  try {
    const result = await siteAdminApi.users(
      {
        q: keyword.value.trim() || undefined,
        role: roleFilter.value === 'all' ? undefined : roleFilter.value,
        active:
          activeFilter.value === 'all'
            ? undefined
            : activeFilter.value === 'active',
        page: page.value,
        pageSize,
      },
      controller.signal,
    )
    if (version !== requestVersion || controller.signal.aborted) return
    users.value = result.items
    total.value = result.total
  } catch (error: unknown) {
    if (version === requestVersion && !controller.signal.aborted)
      errorMessage.value = getApiErrorMessage(error)
  } finally {
    if (version === requestVersion) isLoading.value = false
  }
}

const dialog = ref<{
  user: SiteAdminUser
  kind: 'role' | 'isActive' | 'password'
  nextRole?: SiteRole
  nextActive?: boolean
} | null>(null)
const dialogTitleId = useId()
const reason = ref('')
const newPassword = ref(''),
  confirmPassword = ref('')
watch(dialog, () => {
  newPassword.value = ''
  confirmPassword.value = ''
})
const isSubmitting = ref(false)
const dialogError = useNotificationMessage('error')
const isSelf = (id: string) => id === auth.user?.id

function changeRole(userId: string, nextRole: SiteRole) {
  const user = usersById.value.get(userId)
  if (!user || isSelf(user.id) || nextRole === user.role) return
  dialog.value = { user, kind: 'role', nextRole }
  reason.value = ''
  dialogError.value = ''
}

function toggleActive(userId: string) {
  const user = usersById.value.get(userId)
  if (!user || isSelf(user.id)) return
  dialog.value = { user, kind: 'isActive', nextActive: !user.isActive }
  reason.value = ''
  dialogError.value = ''
}

const canSubmit = computed(
  () =>
    !isSubmitting.value &&
    reason.value.trim().length > 0 &&
    (dialog.value?.kind !== 'password' ||
      (new TextEncoder().encode(newPassword.value).length >= 12 &&
        new TextEncoder().encode(newPassword.value).length <= 72 &&
        newPassword.value === confirmPassword.value)),
)
function changePassword(userId: string) {
  const user = usersById.value.get(userId)
  if (!user || isSelf(userId)) return
  reason.value = ''
  dialogError.value = ''
  dialog.value = { user, kind: 'password' }
}
async function submitPatch() {
  if (!dialog.value || !canSubmit.value) return
  isSubmitting.value = true
  dialogError.value = ''
  try {
    if (dialog.value.kind === 'password') {
      await siteAdminApi.setPassword(
        dialog.value.user.id,
        newPassword.value,
        reason.value.trim(),
      )
      actionMessage.value = t('adminUsers.passwordUpdated', {
        name: dialog.value.user.displayName,
      })
      dialog.value = null
      return
    }
    const payload =
      dialog.value.kind === 'role'
        ? { role: dialog.value.nextRole, reason: reason.value.trim() }
        : { isActive: dialog.value.nextActive, reason: reason.value.trim() }
    const updated = await siteAdminApi.patchUser(dialog.value.user.id, payload)
    const index = users.value.findIndex((item) => item.id === updated.id)
    if (index >= 0) users.value[index] = { ...users.value[index], ...updated }
    actionMessage.value =
      dialog.value.kind === 'role'
        ? t('adminUsers.roleUpdated', { name: updated.displayName })
        : updated.isActive
          ? t('adminUsers.activated', { name: updated.displayName })
          : t('adminUsers.suspended', { name: updated.displayName })
    dialog.value = null
    void load()
  } catch (error: unknown) {
    dialogError.value = getApiErrorMessage(error)
  } finally {
    isSubmitting.value = false
  }
}

// Domain ranks are used only by the shared permission checks; site groups retain their own labels.
function siteRoleToDomainRole(site: SiteRole): AdminUserRow['role'] {
  if (site === 'admin') return 'super_admin'
  if (site === 'moderator') return 'admin'
  return 'member'
}
const permissionRows = computed<AdminUserRow[]>(() =>
  users.value.map((user) => ({
    userId: user.id,
    displayName: user.displayName || user.email,
    email: user.email,
    role: siteRoleToDomainRole(user.role),
    joinedAt: user.createdAt,
    allowPermissions: user.allowPermissions ?? [],
    denyPermissions: user.denyPermissions ?? [],
  })),
)
const accountColumns = computed<DataTableColumns<AdminUserRow>>(() => [
  {
    title: t('adminUsers.status'),
    key: 'accountStatus',
    width: 96,
    render: (row) => {
      const user = usersById.value.get(row.userId)
      return user
        ? h(
            NTag,
            {
              size: 'small',
              bordered: false,
              type: user.isActive ? 'success' : 'error',
            },
            {
              default: () =>
                t(
                  user.isActive
                    ? 'adminUsers.active'
                    : 'adminUsers.suspendedTag',
                ),
            },
          )
        : '—'
    },
  },
])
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
    <UserPermissionManagement
      :domain-id="domainId"
      :users="permissionRows"
      :current-role="role"
      :current-user-id="auth.user?.id ?? ''"
      :loading="isLoading"
      :show-role-filter="false"
      :extra-columns="accountColumns"
      :min-table-width="1040"
      @search="submitSearch"
      @applied="refreshUsers"
    >
      <template #search-panel>
        <SearchPanel embedded @submit="submitSearch">
          <template #search>
            <input
              v-model="keyword"
              type="search"
              maxlength="128"
              :placeholder="$t('adminUsers.searchPlaceholder')"
              :aria-label="$t('common.search')"
            />
            <button type="submit" class="primary">
              {{ $t('common.search') }}
            </button>
          </template>
          <template #below>
            <label>
              <span>{{ $t('permissions.column.role') }}</span>
              <select v-model="roleFilter">
                <option value="all">
                  {{ $t('permissions.filter.allRoles') }}
                </option>
                <option
                  v-for="option in roleOptions"
                  :key="option.value"
                  :value="option.value"
                >
                  {{ option.label }}
                </option>
              </select>
            </label>
            <label>
              <span>{{ $t('adminUsers.status') }}</span>
              <select v-model="activeFilter">
                <option value="all">
                  {{ $t('permissions.filter.allStatuses') }}
                </option>
                <option value="active">{{ $t('adminUsers.active') }}</option>
                <option value="suspended">
                  {{ $t('adminUsers.suspendedTag') }}
                </option>
              </select>
            </label>
          </template>
        </SearchPanel>
      </template>
      <template #role="{ user }">
        <NSelect
          :value="usersById.get(user.userId)?.role"
          :options="roleOptions"
          size="small"
          :disabled="isSelf(user.userId) || isSubmitting"
          :title="isSelf(user.userId) ? $t('adminUsers.cannotModifySelf') : ''"
          @update:value="(value: SiteRole) => changeRole(user.userId, value)"
        />
      </template>
      <template #actions="{ user }">
        <NButton
          size="small"
          :disabled="isSelf(user.userId) || isSubmitting"
          @click="changePassword(user.userId)"
        >
          {{ $t('adminUsers.resetPassword') }}
        </NButton>
        <NButton
          size="small"
          :type="usersById.get(user.userId)?.isActive ? 'error' : 'default'"
          :disabled="isSelf(user.userId) || isSubmitting"
          :title="isSelf(user.userId) ? $t('adminUsers.cannotModifySelf') : ''"
          @click="toggleActive(user.userId)"
        >
          {{
            usersById.get(user.userId)?.isActive
              ? $t('adminUsers.suspend')
              : $t('adminUsers.activate')
          }}
        </NButton>
      </template>
      <template #footer>
        <p v-if="pages === 1" class="muted user-list-total">
          {{ $t('pagination.summary', { total, page, pages }) }}
        </p>
        <PaginationBar v-model:page="page" :pages="pages" :total="total" />
      </template>
    </UserPermissionManagement>

    <NModal
      v-if="dialog"
      :show="true"
      :mask-closable="!isSubmitting"
      :close-on-esc="!isSubmitting"
      @update:show="
        (value) => {
          if (!value) dialog = null
        }
      "
    >
      <div
        class="card admin-dialog"
        role="dialog"
        aria-modal="true"
        :aria-labelledby="dialogTitleId"
      >
        <h2 :id="dialogTitleId">
          {{
            dialog.kind === 'role'
              ? $t('adminUsers.changeRole', {
                  role: roleOptions.find(
                    (option) => option.value === dialog?.nextRole,
                  )?.label,
                })
              : dialog.kind === 'password'
                ? $t('adminUsers.resetPassword')
                : dialog.nextActive
                  ? $t('adminUsers.activate')
                  : $t('adminUsers.suspend')
          }}
          · {{ dialog.user.displayName }}
        </h2>
        <p
          v-if="dialog.kind === 'isActive' && !dialog.nextActive"
          class="muted"
        >
          {{ $t('adminUsers.suspendHint') }}
        </p>
        <template v-if="dialog.kind === 'password'">
          <p class="muted">
            {{ $t('adminUsers.passwordHint') }}
          </p>
          <label class="admin-reason">
            {{ $t('adminUsers.newPassword') }}
            <NInput
              v-model:value="newPassword"
              type="password"
              autocomplete="new-password"
              show-password-on="click"
              :input-props="{ 'aria-label': t('adminUsers.newPassword') }"
              :disabled="isSubmitting"
            />
          </label>
          <label class="admin-reason">
            {{ $t('adminUsers.confirmPassword') }}
            <NInput
              v-model:value="confirmPassword"
              type="password"
              autocomplete="new-password"
              show-password-on="click"
              :input-props="{ 'aria-label': t('adminUsers.confirmPassword') }"
              :status="
                confirmPassword && confirmPassword !== newPassword
                  ? 'error'
                  : undefined
              "
              :disabled="isSubmitting"
            />
          </label>
          <span
            v-if="confirmPassword && confirmPassword !== newPassword"
            role="alert"
            class="password-mismatch"
            >{{ $t('adminUsers.passwordMismatch') }}</span
          >
        </template>
        <label class="admin-reason">
          {{ $t('permissions.dialog.reason') }}
          <textarea
            v-model="reason"
            rows="2"
            maxlength="2048"
            :disabled="isSubmitting"
          />
        </label>
        <div class="button-row">
          <NButton
            type="primary"
            :loading="isSubmitting"
            :disabled="!canSubmit"
            @click="submitPatch"
          >
            {{ $t('common.confirm') }}
          </NButton>
          <NButton :disabled="isSubmitting" @click="dialog = null">
            {{ $t('common.cancel') }}
          </NButton>
        </div>
      </div>
    </NModal>
  </section>
</template>

<style scoped>
.admin-users {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.user-list-total {
  margin: 14px 0 0;
  font-size: 0.82rem;
  text-align: right;
}
.admin-dialog {
  width: min(480px, calc(100vw - 32px));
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
.password-mismatch {
  color: var(--danger);
  font-size: 13px;
}
</style>
