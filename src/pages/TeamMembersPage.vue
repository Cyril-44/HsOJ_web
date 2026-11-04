<script setup lang="ts">
import { computed, h, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  NBadge,
  NButton,
  NDataTable,
  NModal,
  NSelect,
  NTag,
  type DataTableColumns,
} from 'naive-ui'
import { useI18n } from 'vue-i18n'
import { RouterLink } from 'vue-router'
import { teamApi } from '../features/team/api'
import type {
  BlacklistEntry,
  TeamMember,
  TeamRole,
} from '../features/team/types'
import type { AdminUserRow } from '../features/admin/types'
import UserPermissionManagement from '../features/admin/components/UserPermissionManagement.vue'
import TeamAdmissions from '../features/social/TeamAdmissions.vue'
import UserPicker from '../features/social/UserPicker.vue'
import { admissionApi } from '../features/social/api'
import ReasonAction from '../shared/components/ReasonAction.vue'
import PaginationBar from '../shared/components/PaginationBar.vue'
import SearchPanel from '../shared/components/SearchPanel.vue'
import { useDomain } from '../shared/domain/useDomain'
import { outranks, roleLabelKey } from '../shared/domain/role-catalog'
import { useAuthStore } from '../features/auth/stores/auth'
import { getApiErrorMessage } from '../shared/api/http'
import { useNotificationMessage } from '../shared/notifications/notifications'
import { useDebouncedSearch } from '../shared/composables/useDebouncedSearch'
const { t } = useI18n(),
  auth = useAuthStore(),
  { domainId, role } = useDomain()
const members = ref<TeamMember[]>([]),
  blacklist = ref<BlacklistEntry[]>([])
const loading = ref(false),
  total = ref(0),
  page = ref(1),
  pageSize = 50
const keyword = ref(''),
  roleFilter = ref<TeamRole | 'all'>('all'),
  tab = ref('members'),
  pendingCount = ref(0)
const error = useNotificationMessage('error'),
  success = useNotificationMessage('success')
const canManage = computed(
  () =>
    auth.user?.role === 'admin' ||
    ['owner', 'super_admin', 'admin'].includes(role.value),
)
const effectiveRole = computed(() =>
  auth.user?.role === 'admin' ? ('owner' as const) : role.value,
)
const roles = computed(() =>
  ['member', 'admin', 'super_admin', 'owner'].map((value) => ({
    value,
    label: t(roleLabelKey(value as TeamRole)),
  })),
)
const assignableRoles = computed(() =>
  roles.value.filter(
    (option) =>
      option.value !== 'owner' &&
      outranks(effectiveRole.value, option.value as TeamRole),
  ),
)
const rows = computed<AdminUserRow[]>(() =>
  members.value.map((member) => ({
    ...member,
    displayName: member.displayName || member.userId.slice(0, 8),
    allowPermissions: member.allowPermissions ?? [],
    denyPermissions: member.denyPermissions ?? [],
  })),
)
const membersById = computed(
  () => new Map(members.value.map((item) => [item.userId, item])),
)
let version = 0,
  controller: AbortController | undefined,
  disposed = false
onBeforeUnmount(() => {
  disposed = true
  version++
  controller?.abort()
})
function search() {
  if (page.value !== 1) page.value = 1
  else void load()
}
const searchDebounce = useDebouncedSearch(keyword, 300, search)
function submitSearch() {
  searchDebounce.cancel()
  search()
}
function refreshMembers() {
  searchDebounce.cancel()
  void load()
}
let resettingDomain = false
watch(
  roleFilter,
  () => {
    if (!resettingDomain) submitSearch()
  },
  { flush: 'sync' },
)
watch(page, () => {
  searchDebounce.cancel()
  void load()
})
watch(domainId, () => {
  resettingDomain = true
  searchDebounce.cancel()
  const resetPage = page.value !== 1
  if (resetPage) page.value = 1
  keyword.value = ''
  roleFilter.value = 'all'
  searchDebounce.cancel()
  resettingDomain = false
  if (!resetPage) void load()
  void loadRequests()
})
async function load() {
  controller?.abort()
  controller = new AbortController()
  const run = ++version,
    signal = controller.signal
  loading.value = true
  try {
    const result = await teamApi.members(
      domainId.value,
      {
        q: keyword.value.trim() || undefined,
        role: roleFilter.value === 'all' ? undefined : roleFilter.value,
        page: page.value,
        pageSize,
      },
      signal,
    )
    if (run !== version || disposed) return
    members.value = result.items
    total.value = result.total
  } catch (cause) {
    if (run === version && !signal.aborted)
      error.value = getApiErrorMessage(cause)
  } finally {
    if (run === version) loading.value = false
  }
}
async function loadRequests() {
  const id = domainId.value
  try {
    const result = await admissionApi.requests(id, 1, 'pending')
    if (!disposed && domainId.value === id) pendingCount.value = result.total
  } catch (cause) {
    if (!disposed) error.value = getApiErrorMessage(cause)
  }
}
async function loadBlacklist() {
  if (!canManage.value) return
  const id = domainId.value
  try {
    const result = await teamApi.blacklist(id)
    if (!disposed && domainId.value === id) blacklist.value = result.items
  } catch (cause) {
    error.value = getApiErrorMessage(cause)
  }
}
watch(tab, (value) => {
  if (value === 'blacklist') void loadBlacklist()
  if (value === 'members') void load()
})
function changed() {
  void load()
  void loadRequests()
}
function manageable(member?: TeamMember) {
  return (
    !!member &&
    canManage.value &&
    member.userId !== auth.user?.id &&
    outranks(effectiveRole.value, member.role)
  )
}
const mutating = ref(false)
async function run(action: () => Promise<unknown>, message: string) {
  if (mutating.value) return
  mutating.value = true
  try {
    await action()
    success.value = t(message)
    await load()
    await loadRequests()
    if (tab.value === 'blacklist') await loadBlacklist()
  } catch (cause) {
    error.value = getApiErrorMessage(cause)
  } finally {
    mutating.value = false
  }
}
function changeRole(user: AdminUserRow, next: Exclude<TeamRole, 'owner'>) {
  if (next === user.role) return
  void run(
    () =>
      teamApi.addMember(domainId.value, {
        userId: user.userId,
        role: next,
        reason: t('team.reasons.changeRole'),
      }),
    'team.roleUpdated',
  )
}
const addOpen = ref(false),
  addUser = ref(''),
  addRole = ref<Exclude<TeamRole, 'owner'>>('member'),
  addReason = ref('')
watch(addOpen, (open) => {
  if (open) {
    addUser.value = ''
    addRole.value = 'member'
    addReason.value = ''
  }
})
async function addMember() {
  if (!addUser.value || !addReason.value.trim()) return
  await run(async () => {
    await teamApi.addMember(domainId.value, {
      userId: addUser.value,
      role: addRole.value,
      reason: addReason.value.trim(),
    })
    addOpen.value = false
  }, 'team.memberAdded')
}
const accountColumns = computed<DataTableColumns<AdminUserRow>>(() => [
  {
    key: 'account',
    title: t('adminUsers.status'),
    width: 100,
    render: (row) =>
      membersById.value.get(row.userId)?.isActive === false
        ? h(
            NTag,
            { type: 'error', bordered: false, size: 'small' },
            { default: () => t('adminUsers.suspendedTag') },
          )
        : '—',
  },
])
const blacklistColumns = computed<DataTableColumns<BlacklistEntry>>(() => [
  {
    key: 'name',
    title: t('permissions.column.user'),
    minWidth: 180,
    render: (row) =>
      h(
        RouterLink,
        { to: `/users/${row.userId}/profile` },
        { default: () => row.displayName || row.userId.slice(0, 8) },
      ),
  },
  { key: 'reason', title: t('permissions.dialog.reason'), minWidth: 200 },
  {
    key: 'createdAt',
    title: t('adminLogs.col.time'),
    width: 170,
    render: (row) => new Date(row.createdAt).toLocaleString(),
  },
  {
    key: 'actions',
    title: t('common.actions'),
    width: 130,
    render: (row) =>
      h(ReasonAction, {
        actionLabel: t('team.unblacklist'),
        autoReason: t('team.reasons.unblacklist'),
        buttonClass: 'secondary',
        onRun: (reason: string) =>
          run(
            () => teamApi.unblacklistUser(domainId.value, row.userId, reason),
            'team.unblacklisted',
          ),
      }),
  },
])
onMounted(() => {
  void load()
  void loadRequests()
})
</script>
<template>
  <section class="page team-members">
    <div class="page-heading">
      <h1>{{ $t('team.tabs.members') }}</h1>
      <NButton v-if="canManage" type="primary" @click="addOpen = true">
        + {{ $t('team.addMember') }}
      </NButton>
    </div>
    <section class="card team-management-panel">
      <nav class="management-tabs" :aria-label="$t('team.tabs.members')">
        <button :class="{ active: tab === 'members' }" @click="tab = 'members'">
          {{ $t('social.membersTab') }}
        </button>
        <button
          :class="{ active: tab === 'requests' }"
          @click="tab = 'requests'"
        >
          <NBadge :value="pendingCount" :max="99" :show="pendingCount > 0">
            {{ $t('social.requestsTab') }}
          </NBadge>
        </button>
        <button
          v-if="canManage"
          :class="{ active: tab === 'blacklist' }"
          @click="tab = 'blacklist'"
        >
          {{ $t('team.blacklist') }}
        </button>
      </nav>
      <UserPermissionManagement
        v-if="tab === 'members'"
        :domain-id="domainId"
        :users="rows"
        :current-role="effectiveRole"
        :current-user-id="auth.user?.id ?? ''"
        :loading="loading"
        :show-role-filter="false"
        :show-local-filters="false"
        :show-joined-at="false"
        :extra-columns="accountColumns"
        :min-table-width="1000"
        @search="submitSearch"
        @applied="refreshMembers"
      >
        <template #search-panel>
          <SearchPanel embedded @submit="submitSearch">
            <template #search>
              <input
                v-model="keyword"
                type="search"
                maxlength="128"
                :placeholder="$t('social.memberSearch')"
                :aria-label="$t('common.search')"
              />
              <button type="submit" class="primary">
                {{ $t('common.search') }}
              </button>
            </template>
            <template #below>
              <label>
                <span>{{ $t('permissions.column.role') }}</span>
                <NSelect
                  v-model:value="roleFilter"
                  :options="[
                    { value: 'all', label: t('permissions.filter.allRoles') },
                    ...roles,
                  ]"
                  size="small"
                  class="role-filter"
                />
              </label>
            </template>
          </SearchPanel>
        </template>
        <template #role="{ user }">
          <NSelect
            v-if="manageable(membersById.get(user.userId)!)"
            :value="user.role"
            :options="assignableRoles"
            size="small"
            :disabled="mutating"
            @update:value="(value) => changeRole(user, value)"
          /><NTag v-else size="small" :bordered="false">
            {{ $t(roleLabelKey(user.role)) }}
          </NTag>
        </template>
        <template #actions="{ user }">
          <template v-if="manageable(membersById.get(user.userId)!)">
            <ReasonAction
              :action-label="$t('team.removeMember')"
              :auto-reason="$t('team.reasons.removeMember')"
              button-class="secondary"
              @run="
                (reason) =>
                  run(
                    () =>
                      teamApi.removeMember(domainId, user.userId, { reason }),
                    'team.memberRemoved',
                  )
              "
            />
            <ReasonAction
              :action-label="$t('team.removeAndBlacklist')"
              :auto-reason="$t('team.reasons.blacklist')"
              button-class="danger"
              @run="
                (reason) =>
                  run(
                    () =>
                      teamApi.removeMember(domainId, user.userId, {
                        reason,
                        alsoBlacklist: true,
                      }),
                    'team.memberRemoved',
                  )
              "
            />
          </template>
        </template>
        <template #footer>
          <PaginationBar
            v-model:page="page"
            :pages="Math.max(1, Math.ceil(total / pageSize))"
            :total="total"
          />
        </template>
      </UserPermissionManagement>
      <TeamAdmissions v-else-if="tab === 'requests'" @changed="changed" />
      <NDataTable
        v-else-if="canManage"
        :columns="blacklistColumns"
        :data="blacklist"
        :row-key="(row: BlacklistEntry) => row.userId"
        :bordered="false"
        :scroll-x="720"
        size="small"
      />
    </section>
    <NModal
      v-model:show="addOpen"
      preset="card"
      :title="$t('team.addMember')"
      :style="{ width: 'min(480px, calc(100vw - 32px))' }"
      :mask-closable="!mutating"
      :close-on-esc="!mutating"
      :closable="!mutating"
    >
      <form class="member-add-form" @submit.prevent="addMember">
        <label
          >{{ $t('permissions.column.user')
          }}<UserPicker v-model="addUser" :disabled="mutating"
        /></label>
        <label
          >{{ $t('team.memberRole')
          }}<NSelect
            v-model:value="addRole"
            :options="assignableRoles"
            :disabled="mutating"
        /></label>
        <label
          >{{ $t('permissions.dialog.reason')
          }}<textarea
            v-model="addReason"
            required
            maxlength="2048"
            rows="2"
            :disabled="mutating"
          />
        </label>
        <div class="button-row">
          <NButton
            attr-type="submit"
            type="primary"
            :loading="mutating"
            :disabled="!addUser || !addReason.trim()"
          >
            {{ $t('common.confirm') }} </NButton
          ><NButton :disabled="mutating" @click="addOpen = false">
            {{ $t('common.cancel') }}
          </NButton>
        </div>
      </form>
    </NModal>
  </section>
</template>
<style scoped>
.team-members {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.team-management-panel {
  min-width: 0;
}
.management-tabs {
  display: flex;
  gap: 4px;
  border-bottom: 1px solid var(--border);
  margin-bottom: 16px;
}
.management-tabs button {
  border: 0;
  border-radius: 0;
  background: transparent;
  color: var(--muted);
  padding: 12px 18px;
  border-bottom: 2px solid transparent;
}
.management-tabs button.active {
  color: var(--primary);
  border-color: var(--primary);
  background: var(--primary-soft);
}
.management-tabs button:hover {
  color: var(--primary);
  background: var(--primary-soft);
}
.team-management-panel :deep(.user-permission-management),
.team-management-panel :deep(.team-admissions) {
  padding: 0;
  border: 0;
  box-shadow: none;
  background: transparent;
}
.role-filter {
  min-width: 150px;
}
.member-add-form,
.member-add-form label {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.member-add-form {
  gap: 16px;
}
@media (max-width: 600px) {
  .management-tabs button {
    padding: 10px;
  }
}
</style>
