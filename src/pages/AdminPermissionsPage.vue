<script setup lang="ts">
import { useNotificationMessage } from '../shared/notifications/notifications'
import { useI18n } from 'vue-i18n'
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
 * 用户数据源按域拼装：团队域 = /teams/{teamId}/members + /users/{id}/profile；
 * 全局域的用户检索端点尚未在 openapi 定稿，先给出提示（组件本身只吃
 * `users` props，端点上线后仅需替换这里的加载逻辑）。
 */
const { t } = useI18n()
const auth = useAuthStore()
const { domainId, isGlobal, profile, role } = useDomain()

const rows = ref<AdminUserRow[]>([])
const isLoading = ref(true)
const errorMessage = useNotificationMessage('error')
const notice = ref('')

const currentRole = computed(() => role.value)

async function loadUsers() {
  isLoading.value = true
  errorMessage.value = ''
  notice.value = ''
  rows.value = []
  try {
    if (isGlobal.value) {
      notice.value = t('permissions.globalNotice')
      return
    }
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

    <p
      v-if="notice"
      class="muted card status-card"
    >
      {{ notice }}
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
