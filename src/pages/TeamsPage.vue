<script setup lang="ts">
import { useRouter } from 'vue-router'
const router = useRouter()
import { useNotificationMessage } from '../shared/notifications/notifications'
import { onMounted, ref, watch } from 'vue'
import { teamApi } from '../features/team/api'
import type { TeamListScope, TeamProfile } from '../features/team/types'
import { getApiErrorMessage } from '../shared/api/http'
import { useServerPagination } from '../shared/composables/useServerPagination'
import { useDebouncedSearch } from '../shared/composables/useDebouncedSearch'
import PaginationBar from '../shared/components/PaginationBar.vue'
import SearchPanel from '../shared/components/SearchPanel.vue'
import DirectoryPanel from '../shared/components/DirectoryPanel.vue'

/** 团队目录：服务端执行名称/简介搜索、成员范围筛选与分页。 */

const scope = ref<TeamListScope>('all')
const keyword = ref('')
const errorMessage = useNotificationMessage('error')
const SCOPES: Array<{ value: TeamListScope; labelKey: string }> = [
  { value: 'all', labelKey: 'team.scope.all' },
  { value: 'joined', labelKey: 'team.scope.joined' },
  { value: 'owned', labelKey: 'team.scope.owned' },
]
const {
  items: teams,
  isLoading,
  page,
  pageCount,
  total,
  go,
  load: loadPage,
} = useServerPagination<TeamProfile>({
  kind: 'teams',
  fetchPage: (page, pageSize) =>
    teamApi
      .list({
        scope: scope.value,
        q: keyword.value.trim() || undefined,
        page,
        pageSize,
      })
      .then((result) => { errorMessage.value = ''; return result }).catch((cause) => {
        errorMessage.value = getApiErrorMessage(cause)
        throw cause
      }),
})
function loadTeams() {
  pendingSearch.cancel()
  errorMessage.value = ''
  return loadPage(1)
}
const pendingSearch = useDebouncedSearch(keyword, 300, () => void loadPage(1))

function initials(name: string): string {
  return name.slice(0, 1).toUpperCase()
}

watch(scope, () => void loadTeams())
onMounted(loadTeams)
</script>

<template>
  <section class="page teams-page">
    <div class="page-heading">
      <div>
        <h1>{{ $t('team.title') }}</h1>
      </div>
      <RouterLink
        class="primary"
        :to="'/teams/new'"
      >
        + {{ $t('team.add') }}
      </RouterLink>
    </div>

    <!-- 创建团队 -->

    <!-- 显示范围：一行三块，圆形勾选框 -->
    <DirectoryPanel>
      <template #filters>
        <SearchPanel embedded @submit="loadTeams">
      <template #above>
        <div class="team-scope-options" role="group" :aria-label="$t('team.title')">
          <label
            v-for="option in SCOPES"
            :key="option.value"
            class="team-scope-option"
          >
            <input
              v-model="scope"
              type="radio"
              name="team-scope"
              :value="option.value"
              class="team-scope-radio"
            >
            <span class="team-scope-check" />
            <span>{{ $t(option.labelKey) }}</span>
          </label>
        </div>
      </template>
      <template #search>
        <input
          v-model="keyword"
          type="search"
          :aria-label="$t('common.search')"
          :placeholder="$t('common.search')"
        >
        <button class="primary" type="submit">
          {{ $t('common.search') }}
        </button>
      </template>
    </SearchPanel>
      </template>

    <div
      v-if="isLoading"
      class="card status-card"
    >
      {{ $t('common.loading') }}
    </div>
    <div
      v-else-if="teams.length === 0"
      class="card status-card"
    >
      {{ $t('common.empty') }}
    </div>

    <!-- 全宽团队卡片列表 -->
    <div
      v-else
      class="team-card-list"
    >
      <button
        v-for="team in teams"
        :key="team.id"
        type="button"
        class="team-card"
        @click="router.push(`/team/${team.id}/home`)"
      >
        <img
          v-if="team.iconUrl"
          class="team-card-icon"
          :src="team.iconUrl"
          :alt="team.name"
        >
        <span
          v-else
          class="team-card-icon team-card-icon--fallback"
        >{{
          initials(team.name)
        }}</span>
        <span class="team-card-main">
          <span class="team-card-name">
            {{ team.name }}
            <span
              v-if="team.isOwner"
              class="team-card-badge"
            >{{
              $t('team.scope.ownedBadge')
            }}</span>
          </span>
          <span class="team-card-signature">
            {{ team.description || $t('team.noSignature') }}
          </span>
        </span>
        <span class="team-card-side">
          <span
            v-if="team.memberCount !== undefined"
            class="muted"
          >{{
            $t('team.memberCount', { n: team.memberCount })
          }}</span>
          <span class="team-card-uuid mono">{{ team.id }}</span>
        </span>
      </button>
    </div>

    <PaginationBar
      :page="page"
      :pages="pageCount"
      :total="total"
      @update:page="go"
    />
      </DirectoryPanel>
  </section>
</template>

<style scoped>
.teams-page {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.team-create-form {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.team-create-form label {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 14px;
}

.team-scope-options {
  display: flex;
  align-items: center;
  gap: 24px;
  flex-wrap: wrap;
}

.team-scope-option {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  font-size: 14px;
}

.team-scope-radio {
  position: absolute;
  opacity: 0;
  pointer-events: none;
}

/* 圆形勾选框 */
.team-scope-check {
  width: 16px;
  height: 16px;
  border-radius: 50%;
  border: 2px solid color-mix(in srgb, currentColor 40%, transparent);
  display: inline-block;
  position: relative;
  flex: none;
  transition: border-color 0.15s ease;
}

.team-scope-radio:checked + .team-scope-check {
  border-color: currentColor;
}

.team-scope-radio:checked + .team-scope-check::after {
  content: '';
  position: absolute;
  inset: 3px;
  border-radius: 50%;
  background: currentColor;
}

.team-scope-radio:focus-visible + .team-scope-check {
  outline: 2px solid currentColor;
  outline-offset: 2px;
}

.team-card-list {
  display: flex;
  flex-direction: column;
  border-block: 1px solid var(--border);
}

.team-card {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  padding: 10px 12px;
  text-align: left;
  cursor: pointer;
  font: inherit;
  color: inherit;
  background: transparent;
  border: 0;
  border-bottom: 1px solid var(--border);
  border-radius: 0;
}

.team-card:last-child {
  border-bottom: 0;
}

.team-card:hover {
  background: color-mix(in srgb, currentColor 4%, transparent);
}

.team-card-icon {
  width: 44px;
  height: 44px;
  border-radius: 12px;
  object-fit: cover;
  flex: none;
}

.team-card-icon--fallback {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-weight: 700;
  font-size: 18px;
  background: color-mix(in srgb, #4c6ef5 18%, transparent);
  color: #4c6ef5;
}

.team-card-main {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  flex: 1;
}

.team-card-name {
  font-weight: 600;
  font-size: 16px;
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.team-card-badge {
  font-size: 11px;
  padding: 1px 8px;
  border-radius: 999px;
  background: color-mix(in srgb, #e8b93e 18%, transparent);
  color: #b8860b;
}

.team-card-signature {
  font-size: 13px;
  opacity: 0.75;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.team-card-side {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 4px;
  flex: none;
}

.team-card-uuid {
  font-size: 11px;
  color: #9aa4b2;
  user-select: all;
}

@media (max-width: 600px) {
  .team-card {
    align-items: flex-start;
    padding: 10px 8px;
  }

  .team-card-side {
    flex-direction: column;
    align-items: flex-end;
    gap: 4px;
  }
}
</style>
