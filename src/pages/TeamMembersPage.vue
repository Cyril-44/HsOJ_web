<script setup lang="ts">
import { useNotificationMessage } from '../shared/notifications/notifications'
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { teamApi } from '../features/team/api'
import type {
  BlacklistEntry,
  TeamMember,
  TeamRole,
} from '../features/team/types'
import PermissionMatrixDialog from '../features/admin/components/PermissionMatrixDialog.vue'
import TeamAdmissions from '../features/social/TeamAdmissions.vue'
import ReasonAction from '../shared/components/ReasonAction.vue'
import { useDomain } from '../shared/domain/useDomain'
import { outranks, roleLabelKey } from '../shared/domain/role-catalog'
import type { DomainRole } from '../shared/domain/types'
import { useAuthStore } from '../features/auth/stores/auth'
import { getApiErrorMessage } from '../shared/api/http'

/**
 * 团队用户管理：列表形式展示成员（角色徽标）。
 * - 单击成员 → 弹出权限矩阵（PermissionMatrixDialog，与后台面板共用），
 *   可用性要求：当前用户为管理员/超管/团主，且严格高于目标角色；
 * - 管理员可调整角色（add 接口带 role 的 designed 契约）、移除成员
 *   （可同时拉黑）、维护黑名单。
 */
const { t } = useI18n()
const auth = useAuthStore()
const { domainId, role } = useDomain()

const members = ref<TeamMember[]>([])
const blacklist = ref<BlacklistEntry[]>([])
const isLoading = ref(true)
const errorMessage = useNotificationMessage('error')
const actionMessage = useNotificationMessage('success', true)

const isMatrixOpen = ref(false)
const matrixTarget = ref<TeamMember | null>(null)

const isAddOpen = ref(false)
const addUserId = ref('')
const addRole = ref<Exclude<TeamRole, 'owner'> | ''>('')
const addReason = ref('')
const isAddSubmitting = ref(false)

const canManage = computed(() =>
  auth.user?.role==='admin' || ['owner', 'super_admin', 'admin'].includes(role.value),
)
const canViewBlacklist = computed(() => canManage.value)

/** Admin 不能管理 SuperAdmin/Owner；不能操作自己。 */
function manageable(member: TeamMember): boolean {
  return (
    canManage.value &&
    member.userId !== auth.user?.id &&
    outranks(role.value as DomainRole, member.role as DomainRole)
  )
}

function roleTagClass(memberRole: TeamRole): string {
  return `member-role member-role--${memberRole}`
}

async function load() {
  isLoading.value = true
  errorMessage.value = ''
  try {
    const list = await teamApi.members(domainId.value)
    members.value = list.items
    if (canViewBlacklist.value) {
      blacklist.value = (
        await teamApi.blacklist(domainId.value).catch(() => ({ items: [] }))
      ).items
    }
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    isLoading.value = false
  }
}

function openMatrix(member: TeamMember) {
  if (!manageable(member)) return
  matrixTarget.value = member
  isMatrixOpen.value = true
}

async function changeRole(
  member: TeamMember,
  nextRole: Exclude<TeamRole, 'owner'>,
  reason: string,
) {
  errorMessage.value = ''
  actionMessage.value = ''
  try {
    await teamApi.addMember(domainId.value, {
      userId: member.userId,
      role: nextRole,
      reason,
    })
    actionMessage.value = 'team.roleUpdated'
    await load()
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
  }
}

async function removeMember(
  member: TeamMember,
  reason: string,
  alsoBlacklist: boolean,
) {
  errorMessage.value = ''
  actionMessage.value = ''
  try {
    await teamApi.removeMember(domainId.value, member.userId, {
      reason,
      alsoBlacklist,
    })
    actionMessage.value = 'team.memberRemoved'
    await load()
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
  }
}

async function unblacklist(entry: BlacklistEntry, reason: string) {
  errorMessage.value = ''
  actionMessage.value = ''
  try {
    await teamApi.unblacklistUser(domainId.value, entry.userId, reason)
    actionMessage.value = 'team.unblacklisted'
    await load()
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
  }
}

async function addMember() {
  if (!addUserId.value.trim() || !addReason.value.trim()) {
    errorMessage.value = t('team.addMemberRequired')
    return
  }
  isAddSubmitting.value = true
  errorMessage.value = ''
  try {
    await teamApi.addMember(domainId.value, {
      userId: addUserId.value.trim(),
      role: addRole.value === '' ? undefined : addRole.value,
      reason: addReason.value.trim(),
    })
    actionMessage.value = 'team.memberAdded'
    isAddOpen.value = false
    addUserId.value = ''
    addRole.value = ''
    addReason.value = ''
    await load()
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    isAddSubmitting.value = false
  }
}

const ROLE_OPTIONS: Array<{
  value: Exclude<TeamRole, 'owner'>
  labelKey: string
}> = [
  { value: 'member', labelKey: 'role.member' },
  { value: 'admin', labelKey: 'role.admin' },
  { value: 'super_admin', labelKey: 'role.super_admin' },
]

onMounted(load)
</script>

<template>
  <section class="page team-members">
    <div class="page-heading">
      <div>
        <p class="eyebrow">
          {{ $t('team.title') }}
        </p>
        <h1>{{ $t('team.tabs.members') }}</h1>
      </div>
      <button
        v-if="canManage"
        class="primary"
        type="button"
        @click="isAddOpen = !isAddOpen"
      >
        + {{ $t('team.addMember') }}
      </button>
    </div>

    <!-- 添加成员 -->
    <form
      v-if="isAddOpen"
      class="card member-add-form"
      @submit.prevent="addMember"
    >
      <label>
        {{ $t('team.memberUserId') }}
        <input
          v-model="addUserId"
          required
          pattern="[0-9a-fA-F-]{36}"
        >
      </label>
      <label>
        {{ $t('team.memberRole') }}
        <select v-model="addRole">
          <option value="">{{ $t('team.roleDefault') }}</option>
          <option
            v-for="option in ROLE_OPTIONS"
            :key="option.value"
            :value="option.value"
          >
            {{ $t(option.labelKey) }}
          </option>
        </select>
      </label>
      <label>
        {{ $t('team.memberReason') }}
        <input
          v-model="addReason"
          maxlength="2048"
          required
        >
      </label>
      <button
        class="primary"
        type="submit"
        :disabled="isAddSubmitting"
      >
        {{ $t('team.addMember') }}
      </button>
    </form>

    <div
      v-if="isLoading"
      class="card status-card"
    >
      {{ $t('common.loading') }}
    </div>

    <template v-else>
      <TeamAdmissions />
      <!-- 成员列表 -->
      <div class="card member-list">
        <div class="member-row member-row--head">
          <span>{{ $t('permissions.column.user') }}</span>
          <span>{{ $t('permissions.column.role') }}</span>
          <span>{{ $t('common.actions') }}</span>
        </div>
        <div
          v-for="member in members"
          :key="member.userId"
          class="member-row"
          :class="{ 'member-row--clickable': manageable(member) }"
          :title="manageable(member) ? $t('team.clickToAdjust') : ''"
          @click="openMatrix(member)"
        >
          <span class="member-name">
            <RouterLink :to="`/users/${member.userId}/profile`">
              {{ member.displayName ?? member.userId.slice(0, 8) }}
            </RouterLink>
            <span class="mono member-uuid">{{ member.userId.slice(0, 8) }}…</span>
          </span>
          <span :class="roleTagClass(member.role)">
            {{ $t(roleLabelKey(member.role as never)) }}
          </span>
          <span
            class="member-actions"
            @click.stop
          >
            <select
              v-if="manageable(member) && member.role !== 'owner'"
              class="member-role-select"
              :value="member.role"
              @change="
                changeRole(
                  member,
                  ($event.target as HTMLSelectElement).value as Exclude<
                    TeamRole,
                    'owner'
                  >,
                  t('team.reasons.changeRole'),
                )
              "
            >
              <option
                v-for="option in ROLE_OPTIONS"
                :key="option.value"
                :value="option.value"
              >
                {{ $t(option.labelKey) }}
              </option>
            </select>
            <ReasonAction
              v-if="manageable(member) && member.role !== 'owner'"
              :action-label="$t('team.removeMember')"
              :auto-reason="$t('team.reasons.removeMember')"
              button-class="secondary"
              @run="(reason) => removeMember(member, reason, false)"
            />
            <ReasonAction
              v-if="manageable(member) && member.role !== 'owner'"
              :action-label="$t('team.removeAndBlacklist')"
              :auto-reason="$t('team.reasons.blacklist')"
              button-class="danger"
              @run="(reason) => removeMember(member, reason, true)"
            />
            <span
              v-if="!manageable(member) && member.userId !== auth.user?.id"
              class="muted member-locked"
            >{{ $t('permissions.rankInsufficient') }}</span>
          </span>
        </div>
      </div>

      <!-- 黑名单 -->
      <div
        v-if="canViewBlacklist"
        class="card member-list"
      >
        <h2>{{ $t('team.blacklist') }}</h2>
        <p
          v-if="blacklist.length === 0"
          class="muted"
        >
          {{ $t('team.blacklistEmpty') }}
        </p>
        <div
          v-for="entry in blacklist"
          :key="entry.userId"
          class="member-row"
        >
          <span class="member-name">
            {{ entry.displayName ?? entry.userId.slice(0, 8) }}
            <span class="mono member-uuid">{{ entry.userId.slice(0, 8) }}…</span>
          </span>
          <span class="muted">{{ entry.reason || '—' }}</span>
          <span class="member-actions">
            <ReasonAction
              :action-label="$t('team.unblacklist')"
              :auto-reason="$t('team.reasons.unblacklist')"
              button-class="secondary"
              @run="(reason) => unblacklist(entry, reason)"
            />
          </span>
        </div>
      </div>
    </template>

    <!-- 权限矩阵弹窗（与后台面板共用） -->
    <PermissionMatrixDialog
      v-model:show="isMatrixOpen"
      :targets="
        matrixTarget
          ? [
            {
              userId: matrixTarget.userId,
              displayName:
                matrixTarget.displayName ?? matrixTarget.userId.slice(0, 8),
              role: matrixTarget.role as never,
              allowPermissions: matrixTarget.allowPermissions ?? [],
              denyPermissions: matrixTarget.denyPermissions ?? [],
            },
          ]
          : []
      "
      :domain-id="domainId"
      :current-role="role"
      @applied="load"
    />
  </section>
</template>

<style scoped>
.team-members {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.member-add-form {
  display: grid;
  grid-template-columns: 1fr 160px 1fr auto;
  gap: 12px;
  align-items: end;
}

.member-add-form label {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 13px;
}

.member-list {
  display: flex;
  flex-direction: column;
}

.member-row {
  display: grid;
  grid-template-columns: 1fr 120px minmax(240px, auto);
  gap: 12px;
  align-items: center;
  padding: 10px 16px;
  border-bottom: 1px solid color-mix(in srgb, currentColor 8%, transparent);
  font-size: 14px;
}

.member-row:last-child {
  border-bottom: none;
}

.member-row--head {
  font-weight: 600;
  font-size: 12px;
  background: color-mix(in srgb, currentColor 5%, transparent);
}

.member-row--clickable {
  cursor: pointer;
}

.member-row--clickable:hover {
  background: color-mix(in srgb, currentColor 4%, transparent);
}

.member-name {
  display: inline-flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
}

.member-uuid {
  font-size: 11px;
  color: #9aa4b2;
}

.member-role {
  font-size: 12px;
  padding: 2px 10px;
  border-radius: 999px;
  border: 1px solid color-mix(in srgb, currentColor 25%, transparent);
  white-space: nowrap;
}

.member-role--owner {
  color: #b8860b;
  border-color: #b8860b;
  background: color-mix(in srgb, #e8b93e 12%, transparent);
}

.member-role--super_admin {
  color: #e5484d;
  border-color: #e5484d;
}

.member-role--admin {
  color: #4c6ef5;
  border-color: #4c6ef5;
}

.member-actions {
  display: inline-flex;
  gap: 6px;
  align-items: center;
  flex-wrap: wrap;
  justify-content: flex-end;
}

.member-role-select {
  font-size: 13px;
  padding: 2px 6px;
}

.member-locked {
  font-size: 12px;
}

.member-danger {
  color: #e5484d;
}
</style>
