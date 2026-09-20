<script setup lang="ts">
import { useNotificationMessage } from '../shared/notifications/notifications'
import { computed, onMounted, ref } from 'vue'
import { authApi } from '../features/auth/api'
import type { PublicUserSummary } from '../features/auth/types'
import { getApiErrorMessage } from '../shared/api/http'
import { fetchAllPages } from '../shared/api/fetch-all'
import { PAGE_SIZES } from '../shared/pagination'
import { usePagination } from '../shared/composables/usePagination'
import PaginationBar from '../shared/components/PaginationBar.vue'

/**
 * 用户列表（全站用户目录）：昵称搜索 + 客户端分页（50 人/页），
 * 点击进入个人主页；只展示公开只读字段（昵称/签名/角色/注册时间）。
 * GET /users 为 designed 契约，端点未上线时显示错误并可重试。
 */
const users = ref<PublicUserSummary[]>([])
const isLoading = ref(true)
const errorMessage = useNotificationMessage('error')
const keyword = ref('')

const filtered = computed(() => {
  const text = keyword.value.trim().toLowerCase()
  if (!text) return users.value
  return users.value.filter(
    (user) =>
      user.displayName.toLowerCase().includes(text) ||
      (user.signature ?? '').toLowerCase().includes(text),
  )
})

const { page, pageCount, paged } = usePagination(filtered, PAGE_SIZES.users)

function formatTime(iso?: string): string {
  return iso ? new Date(iso).toLocaleDateString() : '—'
}

function initials(name: string): string {
  return name.slice(0, 1).toUpperCase()
}

async function load() {
  isLoading.value = true
  errorMessage.value = ''
  try {
    users.value = await fetchAllPages((cursor) =>
      authApi.listUsers({ cursor }),
    )
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    isLoading.value = false
  }
}

onMounted(load)
</script>

<template>
  <section class="page">
    <div class="page-heading">
      <div>
        <p class="eyebrow">
          {{ $t('common.appName') }}
        </p>
        <h1>{{ $t('users.title') }}</h1>
      </div>
    </div>

    <form
      class="filter-bar card"
      @submit.prevent
    >
      <label>
        {{ $t('common.search') }}
        <input
          v-model="keyword"
          type="search"
          :placeholder="$t('users.searchPlaceholder')"
        >
      </label>
      <button
        class="secondary"
        type="button"
        @click="load"
      >
        {{ $t('common.retry') }}
      </button>
    </form>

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
      {{ errorMessage }}
      <button
        class="primary"
        type="button"
        @click="load"
      >
        {{ $t('common.retry') }}
      </button>
    </div>
    <div
      v-else-if="filtered.length === 0"
      class="card status-card"
    >
      {{ $t('common.empty') }}
    </div>
    <template v-else>
      <div class="card user-list">
        <RouterLink
          v-for="user in paged"
          :key="user.id"
          class="user-row"
          :to="`/users/${user.id}/profile`"
        >
          <span class="user-avatar">{{ initials(user.displayName) }}</span>
          <span class="user-main">
            <span class="user-name">
              {{ user.displayName }}
              <span
                v-if="user.role && user.role !== 'user'"
                class="user-role"
              >{{ $t(`users.role.${user.role}`) }}</span>
            </span>
            <span class="muted user-signature">
              {{ user.signature || $t('team.noSignature') }}
            </span>
          </span>
          <span class="muted user-joined">
            {{ $t('users.joinedAt') }} {{ formatTime(user.createdAt) }}
          </span>
        </RouterLink>
      </div>
      <PaginationBar
        v-model:page="page"
        :pages="pageCount"
        :total="filtered.length"
      />
    </template>
  </section>
</template>

<style scoped>
.user-list {
  display: flex;
  flex-direction: column;
}
.user-row {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 12px 16px;
  text-decoration: none;
  border-bottom: 1px solid color-mix(in srgb, currentColor 8%, transparent);
}
.user-row:last-child {
  border-bottom: none;
}
.user-row:hover {
  background: color-mix(in srgb, currentColor 4%, transparent);
}
.user-avatar {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 38px;
  height: 38px;
  border-radius: 10px;
  font-weight: 700;
  background: color-mix(in srgb, #4c6ef5 16%, transparent);
  color: #4c6ef5;
  flex: none;
}
.user-main {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  flex: 1;
}
.user-name {
  font-weight: 600;
}
.user-role {
  margin-left: 8px;
  padding: 1px 8px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 650;
  background: color-mix(in srgb, #b8860b 14%, transparent);
  color: #b8860b;
}
.user-signature {
  font-size: 13px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.user-joined {
  font-size: 13px;
  white-space: nowrap;
}
</style>
