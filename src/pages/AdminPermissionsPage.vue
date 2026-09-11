<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import UserPermissionManagement from '../features/admin/components/UserPermissionManagement.vue'
import type { AdminUserRow } from '../features/admin/types'
import { authApi } from '../features/auth/api'
import { useAuthStore } from '../features/auth/stores/auth'
import { teamApi } from '../features/team/api'
import { useDomain } from '../shared/domain/useDomain'
import { getApiErrorMessage } from '../shared/api/http'

/**
 * 后台「用户权限集中管理」页面：承载 UserPermissionManagement。
 *
 * 用户数据源按域拼装：团队域 = /teams/{teamId}/members + /users/{id}/profile；
 * 全局域的用户检索端点尚未在 openapi 定稿，先给出提示（组件本身只吃
 * `users` props，端点上线后仅需替换这里的加载逻辑）。
 */
const auth = useAuthStore()
const { domainId, isGlobal, profile, role } = useDomain()

const rows = ref<AdminUserRow[]>([])
const isLoading = ref(true)
const errorMessage = ref('')
const notice = ref('')

const currentRole = computed(() => role.value)

async function loadUsers() {
  isLoading.value = true
  errorMessage.value = ''
  notice.value = ''
  rows.value = []
  try {
    if (isGlobal.value) {
      notice.value = '全域用户检索接口尚未上线，目前支持在团队域内管理成员权限。'
      return
    }
    const [teamProfile, memberIds] = await Promise.all([
      Promise.resolve(profile.value),
      teamApi.members(domainId.value),
    ])
    const list: AdminUserRow[] = []
    for (const userId of memberIds.items) {
      const userProfile = await authApi
        .publicProfile(userId)
        .catch(() => null)
      list.push({
        userId,
        displayName: userProfile?.displayName ?? userId.slice(0, 8),
        role: teamProfile?.ownerId === userId ? 'owner' : 'member',
        joinedAt: teamProfile?.createdAt,
        allowPermissions: [],
        denyPermissions: [],
      })
    }
    rows.value = list
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    isLoading.value = false
  }
}

onMounted(loadUsers)
</script>

<template>
  <section class="page">
    <div class="page-heading">
      <div>
        <p class="eyebrow">
          {{ isGlobal ? $t('domain.global') : $t('domain.team') }}{{ profile ? ` · ${profile.name}` : '' }}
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

    <p
      v-if="notice"
      class="muted card status-card"
    >
      {{ notice }}
    </p>
    <p
      v-if="errorMessage"
      class="error-message card"
    >
      {{ errorMessage }}
    </p>
    <div
      v-if="isLoading"
      class="card status-card"
    >
      {{ $t('common.loading') }}
    </div>

    <UserPermissionManagement
      v-else
      :domain-id="domainId"
      :users="rows"
      :current-role="currentRole"
      :current-user-id="auth.user?.id ?? ''"
    />
  </section>
</template>
