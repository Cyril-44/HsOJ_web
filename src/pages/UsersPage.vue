<script setup lang="ts">
import { useNotificationMessage } from '../shared/notifications/notifications'
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { NTag } from 'naive-ui'
import { authApi } from '../features/auth/api'
import type { PublicUserSummary } from '../features/auth/types'
import { getApiErrorMessage } from '../shared/api/http'
import { useServerPagination } from '../shared/composables/useServerPagination'
import PaginationBar from '../shared/components/PaginationBar.vue'

/** 用户目录：服务端昵称/签名搜索与分页，只展示公开只读字段。 */
const errorMessage = useNotificationMessage('error')
const keyword = ref('')
const {
  items: users,
  isLoading,
  page,
  pageCount,
  total,
  go,
  load: loadPage,
} = useServerPagination<PublicUserSummary>({
  kind: 'users',
  fetchPage: (page, pageSize) =>
    authApi
      .listUsers({ q: keyword.value.trim() || undefined, page, pageSize })
      .then((result) => {
        errorMessage.value = ''
        return result
      })
      .catch((cause) => {
        errorMessage.value = getApiErrorMessage(cause)
        throw cause
      }),
})
let searchTimer: ReturnType<typeof setTimeout> | undefined
watch(keyword, () => {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(load, 300)
})
onBeforeUnmount(() => clearTimeout(searchTimer))

function formatTime(iso?: string): string {
  return iso ? new Date(iso).toLocaleDateString() : '—'
}

function initials(name: string): string {
  return name.slice(0, 1).toUpperCase()
}

function load() {
  clearTimeout(searchTimer)
  errorMessage.value = ''
  return loadPage(1)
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
      class="filter-bar card user-filters"
      @submit.prevent="load"
    >
      <div class="search-row">
        <input
          v-model="keyword"
          type="search"
          :aria-label="$t('common.search')"
          :placeholder="$t('users.searchPlaceholder')"
        >
        <button
          class="primary"
          type="submit"
        >
          {{ $t('common.search') }}
        </button>
      </div>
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
      v-else-if="users.length === 0"
      class="card status-card"
    >
      {{ $t('common.empty') }}
    </div>
    <template v-else>
      <div class="card user-list">
        <RouterLink
          v-for="user in users"
          :key="user.id"
          class="user-row"
          :to="`/users/${user.id}/profile`"
        >
          <span class="user-avatar">{{ initials(user.displayName) }}</span>
          <span class="user-main">
            <span class="user-identity">
              <span class="user-display-name">{{ user.displayName }}</span>
              <span
                v-if="user.role && user.role !== 'user'"
                class="user-role"
              >{{ $t(`users.role.${user.role}`) }}</span>
              <NTag
                v-if="user.isActive === false"
                type="error"
                size="small"
                :bordered="false"
              >
                {{ $t('users.banned') }}
              </NTag>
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
        :page="page"
        :pages="pageCount"
        :total="total"
        @update:page="go"
      />
    </template>
  </section>
</template>

<style scoped>
.user-filters {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  margin-top: 0;
  padding: 14px 16px;
  border-radius: 6px;
  box-shadow: none;
}
.search-row {
  display: flex;
  min-width: 0;
}
.search-row input {
  flex: 1;
  width: 0;
  min-width: 0;
  height: 36px;
  padding: 7px 12px;
  border-radius: 4px 0 0 4px;
  font: inherit;
  font-size: 0.875rem;
}
.search-row input:focus-visible {
  position: relative;
  outline: 2px solid var(--primary);
  outline-offset: -2px;
}
.search-row button {
  flex: none;
  min-width: 80px;
  height: 36px;
  padding: 7px 18px;
  border-radius: 0 4px 4px 0;
}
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
.user-identity {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  font-weight: 600;
}
.user-display-name {
  min-width: 0;
  overflow-wrap: anywhere;
}
.user-role {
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
@media (max-width: 480px) {
  .user-filters {
    padding: 12px;
  }
  .user-row {
    gap: 10px;
    padding: 12px;
    flex-wrap: wrap;
  }
  .user-joined {
    width: 100%;
    padding-left: 48px;
  }
}
</style>
