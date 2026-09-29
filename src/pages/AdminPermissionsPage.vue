<script setup lang="ts">
import { useNotificationMessage } from '../shared/notifications/notifications'
import { computed, onMounted, ref } from 'vue'
import UserPermissionManagement from '../features/admin/components/UserPermissionManagement.vue'
import type { AdminUserRow } from '../features/admin/types'
import { useAuthStore } from '../features/auth/stores/auth'
import { teamApi } from '../features/team/api'
import { useDomain } from '../shared/domain/useDomain'
import { getApiErrorMessage } from '../shared/api/http'
import AdminTabs from '../features/admin/components/AdminTabs.vue'

/**
 * 后台「用户权限集中管理」页面：承载 UserPermissionManagement。
 *
 * 用户数据源按域拼装：全域 = /admin/users（平台管理员，支持关键词检索，
 * 站点角色映射为域角色展示）；团队域 = /teams/{teamId}/members。
 */
const auth = useAuthStore()
const { domainId, isGlobal, profile, role } = useDomain()

const rows = ref<AdminUserRow[]>([])
const isLoading = ref(true)
const errorMessage = useNotificationMessage('error')

const currentRole = computed(() => role.value)

async function loadUsers() {
  isLoading.value = true
  errorMessage.value = ''
  rows.value = []
  try {
    const teamProfile = profile.value
    const memberList = await teamApi.members(domainId.value)
    rows.value = memberList.items.map((member) => ({
      userId: member.userId,
      displayName: member.displayName ?? member.userId.slice(0, 8),
      role: member.role,
      joinedAt: teamProfile?.createdAt,
      allowPermissions: [],
      denyPermissions: [],
    }))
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
    />
  </section>
</template>
