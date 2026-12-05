<script setup lang="ts">
import { useNotificationMessage } from '../shared/notifications/notifications'
import { computed, onMounted, ref, watch } from 'vue'
import { contestApi } from '../features/contest/api'
import { virtualContestPath } from '../features/contest/rules'
import type { ContestRules, VirtualParticipation } from '../features/contest/types'
import { getApiErrorMessage } from '../shared/api/http'
import { useWorkspace } from '../shared/domain/useWorkspace'
import { canCreateInWorkspace } from '../shared/domain/role-catalog'
import { useServerPagination } from '../shared/composables/useServerPagination'
import { useDebouncedSearch } from '../shared/composables/useDebouncedSearch'
import { useAuthStore } from '../features/auth/stores/auth'
import PaginationBar from '../shared/components/PaginationBar.vue'
import SearchPanel from '../shared/components/SearchPanel.vue'
import DirectoryPanel from '../shared/components/DirectoryPanel.vue'

/**
 * 比赛列表（域感知）：全域 /contests、团队 /team/:uuid/contests、
 * 个人 /personal/contests 复用同一页面。创建比赛 gated contest.create
 * + 域种类规则；比赛时间为本地时区展示；游标分页被拉全后转为
 * 客户端数字分页（50 个/页）。
 */
const { teamId, workspacePath, can, isPersonalWorkspace, isTeamWorkspace } =
  useWorkspace()

const errorMessage = useNotificationMessage('error')

const auth = useAuthStore()
const keyword = ref('')
const sort = ref<'createdAt' | 'startsAt'>('startsAt')
const order = ref<'asc' | 'desc'>('asc')
const activeVirtuals = ref<VirtualParticipation[]>([])

const canCreateContest = computed(
  () =>
    can('contest.create') &&
    canCreateInWorkspace(
      isTeamWorkspace.value ? 'team' : 'site',
      'contest.create',
    ),
)

const {
  items,
  isLoading,
  page,
  pageCount,
  total,
  go,
  load: loadPage,
} = useServerPagination<ContestRules>({
  kind: 'contests',
  fetchPage: (page, pageSize) =>
    contestApi
      .list({
        q: keyword.value.trim() || undefined,
        sort: sort.value,
        order: order.value,
        teamId: isTeamWorkspace.value ? teamId.value : undefined,
        ownerId: isPersonalWorkspace.value ? auth.user?.id : undefined,
        page,
        pageSize,
      })
      .catch((cause) => {
        errorMessage.value = getApiErrorMessage(cause)
        throw cause
      }),
})
function load() {
  pendingSearch.cancel()
  errorMessage.value = ''
  return loadPage(1)
}
const pendingSearch = useDebouncedSearch(keyword, 300, () => void loadPage(1))

function contestState(item: ContestRules): 'upcoming' | 'running' | 'ended' {
  const now = Date.now()
  if (now < new Date(item.startsAt).getTime()) return 'upcoming'
  if (now > new Date(item.endsAt).getTime()) return 'ended'
  return 'running'
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleString()
}

watch([sort, order], () => void load())
onMounted(() => {
  void load()
  if (auth.user?.id) {
    void contestApi
      .listVirtuals({ status: 'active' })
      .then((res) => {
        activeVirtuals.value = res.items
      })
      .catch(() => {
        activeVirtuals.value = []
      })
  }
})
</script>

<template>
  <section class="page contests-page">
    <div class="page-heading">
      <div>
        <h1>{{ $t('contest.list') }}</h1>
      </div>
      <RouterLink
        v-if="canCreateContest"
        class="primary"
        :to="workspacePath('/contests/new')"
      >
        + {{ $t('contest.create') }}
      </RouterLink>
    </div>

    <!-- 创建比赛 -->

    <div v-if="activeVirtuals.length > 0" class="card active-virtuals-banner">
      <strong>{{ $t('contest.virtual.activeBannerTitle') }}</strong>
      <div class="active-virtuals-list">
        <RouterLink
          v-for="vp in activeVirtuals"
          :key="vp.id"
          class="active-virtual-chip"
          :to="workspacePath(virtualContestPath(vp.contestId, vp.id))"
        >
          <span>{{ vp.contestName }}</span>
          <span class="virtual-chip-badge">{{
            $t(`contest.virtual.status.${vp.status}`)
          }}</span>
          <span class="virtual-chip-enter">{{
            $t('contest.virtual.enterActive')
          }} →</span>
        </RouterLink>
      </div>
    </div>

    <!-- 筛选 -->
    <DirectoryPanel>
      <template #filters>
        <SearchPanel embedded @submit="load">
          <template #search>
            <input
              v-model="keyword"
              type="search"
              maxlength="256"
              :aria-label="$t('common.search')"
              :placeholder="$t('common.search')"
            />
            <button class="primary" type="submit">
              {{ $t('common.search') }}
            </button>
          </template>
          <template #below>
            <label>
              {{ $t('common.sort') }}
              <select v-model="sort">
                <option value="startsAt">{{ $t('contest.startsAt') }}</option>
                <option value="createdAt">
                  {{ $t('discussion.sortCreatedAt') }}
                </option>
              </select>
            </label>
            <label>
              {{ $t('common.order') }}
              <select v-model="order">
                <option value="asc">{{ $t('common.orderAsc') }}</option>
                <option value="desc">{{ $t('common.orderDesc') }}</option>
              </select>
            </label>
          </template>
        </SearchPanel>
      </template>

      <template v-if="isLoading && items.length === 0" />
      <div
        v-else-if="!isLoading && items.length === 0 && !errorMessage"
        class="card status-card"
      >
        {{ $t('common.empty') }}
      </div>

      <div v-else class="contest-card-list" role="list">
        <RouterLink
          v-for="item in items"
          :key="item.id"
          class="contest-card"
          role="listitem"
          :to="workspacePath(`/contests/${item.id}`)"
        >
          <span class="contest-card-main">
            <span class="contest-card-name">
              {{ item.name }}
              <span
                v-if="item.sitewide"
                class="contest-badge contest-badge--global"
                :title="$t('contest.globalVisibility')"
                >🌐</span
              >
            </span>
            <span class="muted contest-card-meta">
              {{ formatTime(item.startsAt) }} ~ {{ formatTime(item.endsAt) }} ·
              {{ $t('contest.problemCount', { n: item.problems.length }) }}
            </span>
          </span>
          <span class="contest-card-side">
            <span :class="`contest-state contest-state--${contestState(item)}`">
              {{ $t(`contest.state.${contestState(item)}`) }}
            </span>
            <span class="contest-badge">{{
              $t(`contest.format.${item.format}`)
            }}</span>
          </span>
        </RouterLink>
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
.contests-page {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.active-virtuals-banner {
  padding: 12px 16px;
  display: grid;
  gap: 8px;
}
.active-virtuals-list {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.active-virtual-chip {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 6px 12px;
  border: 1px solid var(--border);
  border-radius: 8px;
  color: var(--text);
  text-decoration: none;
  font-size: 0.88rem;
}
.active-virtual-chip:hover {
  border-color: var(--primary);
}
.virtual-chip-badge {
  padding: 2px 7px;
  border-radius: 999px;
  font-size: 0.74rem;
  font-weight: 600;
  color: var(--primary);
  background: color-mix(in srgb, var(--primary) 12%, transparent);
}
.virtual-chip-enter {
  color: var(--primary);
  font-weight: 600;
}

.contest-create-form {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.contest-create-form label {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 14px;
}

.contest-form-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
  gap: 12px;
}

.contest-card-list {
  display: flex;
  flex-direction: column;
  border-block: 1px solid var(--border);
}

.contest-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 10px 12px;
  text-decoration: none;
  border-bottom: 1px solid var(--border);
}

.contest-card:last-child {
  border-bottom: 0;
}

.contest-card:hover {
  background: color-mix(in srgb, currentColor 4%, transparent);
}

.contest-card-main {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.contest-card-name {
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.contest-card-meta {
  font-size: 13px;
}

.contest-card-side {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: none;
}

@media (max-width: 600px) {
  .contest-card {
    align-items: flex-start;
    padding: 10px 8px;
  }

  .contest-card-side {
    flex-direction: column;
    align-items: flex-end;
    gap: 4px;
  }

  .contest-card-meta {
    line-height: 1.4;
  }
}

.contest-state {
  font-size: 12px;
  padding: 2px 10px;
  border-radius: 999px;
  border: 1px solid currentColor;
}

.contest-state--running {
  color: #2f9e6e;
}

.contest-state--upcoming {
  color: #4c6ef5;
}

.contest-state--ended {
  color: #9aa4b2;
}

.contest-badge {
  font-size: 12px;
  padding: 2px 10px;
  border-radius: 999px;
  background: color-mix(in srgb, currentColor 7%, transparent);
}
</style>
