<script setup lang="ts">
import { useNotificationMessage } from '../shared/notifications/notifications'
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { NTag } from 'naive-ui'
import { authApi } from '../features/auth/api'
import type { PublicUserSummary } from '../features/auth/types'
import { getApiErrorMessage } from '../shared/api/http'
import { useServerPagination } from '../shared/composables/useServerPagination'
import PaginationBar from '../shared/components/PaginationBar.vue'
import SearchPanel from '../shared/components/SearchPanel.vue'
import DirectoryPanel from '../shared/components/DirectoryPanel.vue'
import UserIdentity from '../shared/components/UserIdentity.vue'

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
}, { flush: 'sync' })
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
        <h1>{{ $t('users.title') }}</h1>
      </div>
    </div>

    <DirectoryPanel>
      <template #filters>
        <SearchPanel embedded class="user-filters" @submit="load">
      <template #search>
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
      </template>
    </SearchPanel>
      </template>

    <template v-if="isLoading" />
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
              <UserIdentity
                class="user-display-name"
                :user-id="user.id"
                :display-name="user.displayName"
                :role="user.role ?? 'user'"
                :tags="user.tags ?? []"
                :link="false"
                compact
              />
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
      </DirectoryPanel>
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
