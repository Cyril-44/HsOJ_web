<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { siteAdminApi } from '../features/admin/api'
import type { SiteAdminUser } from '../features/admin/types'
import RecaptchaV2 from '../shared/components/RecaptchaV2.vue'
import { isRecaptchaV2Configured } from '../shared/domain/useRecaptcha'
import { useAuthStore } from '../features/auth/stores/auth'
import { getApiErrorMessage } from '../shared/api/http'

/**
 * 管理后台 · 站点用户管理（/admin/users）：
 * - 筛选：关键词（邮箱/昵称）、角色、启用状态；
 * - 操作：调整角色 或 封禁/解封——每次只能改其一，原因必填，
 *   写操作走 reCAPTCHA v2 Checkbox（openapi: v2_checkbox）；
 * - 封禁立即踢下线；管理员不能修改自己的账号（按钮禁用 + 提示）。
 */
const { t } = useI18n()
const auth = useAuthStore()

const users = ref<SiteAdminUser[]>([])
const isLoading = ref(false)
const errorMessage = ref('')
const actionMessage = ref('')

/* --------------------------- 读取（也要 v2） --------------------------- */

const listCaptchaToken = ref('')
const listCaptchaRef = ref<InstanceType<typeof RecaptchaV2> | null>(null)
const patchCaptchaRef = ref<InstanceType<typeof RecaptchaV2> | null>(null)
const listCaptchaReady = computed(
  () => !isRecaptchaV2Configured() || listCaptchaToken.value.length > 0,
)

const keyword = ref('')
const roleFilter = ref<'all' | 'user' | 'moderator' | 'admin'>('all')
const activeFilter = ref<'all' | 'active' | 'suspended'>('all')

async function load() {
  if (isLoading.value || !listCaptchaReady.value) return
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
      },
      listCaptchaToken.value,
    )
    users.value = result.items
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    listCaptchaRef.value?.reset()
    listCaptchaToken.value = ''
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
const patchCaptchaToken = ref('')
const isSubmitting = ref(false)
const dialogError = ref('')

const isSelf = (user: SiteAdminUser) => user.id === auth.user?.id

function changeRole(user: SiteAdminUser, nextRole: 'user' | 'moderator' | 'admin') {
  if (isSelf(user) || nextRole === user.role) return
  dialog.value = { user, kind: 'role', nextRole }
  reason.value = ''
  patchCaptchaToken.value = ''
  dialogError.value = ''
}

function toggleActive(user: SiteAdminUser) {
  if (isSelf(user)) return
  dialog.value = { user, kind: 'isActive', nextActive: !user.isActive }
  reason.value = ''
  patchCaptchaToken.value = ''
  dialogError.value = ''
}

const canSubmit = computed(
  () =>
    !isSubmitting.value &&
    reason.value.trim().length > 0 &&
    (!isRecaptchaV2Configured() || patchCaptchaToken.value.length > 0),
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
    const updated = await siteAdminApi.patchUser(
      dialog.value.user.id,
      payload,
      patchCaptchaToken.value,
    )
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
    patchCaptchaRef.value?.reset()
    patchCaptchaToken.value = ''
    isSubmitting.value = false
  }
}

function roleTagClass(role: SiteAdminUser['role']): string {
  return `admin-role admin-role--${role}`
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleString()
}

onMounted(() => {
  // 未配置验证码（开发环境）时直接拉取。
  if (!isRecaptchaV2Configured()) void load()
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

    <p
      v-if="errorMessage"
      class="error-message card"
    >
      {{ errorMessage }}
    </p>
    <p
      v-if="actionMessage"
      class="success-message card"
    >
      {{ actionMessage }}
    </p>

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
          <option value="all">{{ $t('permissions.filter.allStatuses') }}</option>
          <option value="active">{{ $t('adminUsers.active') }}</option>
          <option value="suspended">{{ $t('adminUsers.suspendedTag') }}</option>
        </select>
      </label>
      <button
        class="secondary"
        type="submit"
        :disabled="!listCaptchaReady"
      >
        {{ $t('common.search') }}
      </button>
    </form>

    <!-- 列表读取也需要 v2 验证码 -->
    <div
      v-if="isRecaptchaV2Configured()"
      class="card status-card"
    >
      <p>{{ $t('adminUsers.listCaptchaHint') }}</p>
      <RecaptchaV2
        ref="listCaptchaRef"
        @expired="listCaptchaToken = ''"
        @verified="(token) => { listCaptchaToken = token; load() }"
      />
    </div>

    <div
      v-else-if="isLoading"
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
        >{{ user.role }}</span>
        <span>
          <span :class="user.isActive ? 'admin-active' : 'admin-suspended'">
            {{ user.isActive ? $t('adminUsers.active') : $t('adminUsers.suspendedTag') }}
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
              changeRole(user, ($event.target as HTMLSelectElement).value as 'user' | 'moderator' | 'admin')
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
              user.isActive ? $t('adminUsers.suspend') : $t('adminUsers.activate')
            }}
          </button>
        </span>
      </div>
    </div>

    <!-- 修改弹窗：role / isActive 二选一 + 原因 + v2 -->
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
          {{ dialog.kind === 'isActive' && dialog.nextActive === false ? $t('adminUsers.suspendHint') : '' }}
        </p>
        <label class="admin-reason">
          {{ $t('permissions.dialog.reason') }}
          <textarea
            v-model="reason"
            rows="2"
            maxlength="2048"
          />
        </label>
        <RecaptchaV2
          ref="patchCaptchaRef"
          @verified="(token) => (patchCaptchaToken = token)"
          @expired="() => (patchCaptchaToken = '')"
        />
        <p
          v-if="dialogError"
          class="error-message"
        >
          {{ dialogError }}
        </p>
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
.admin-users {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.admin-user-grid {
  grid-template-columns: minmax(200px, 1.4fr) 110px 90px 170px minmax(240px, auto);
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
