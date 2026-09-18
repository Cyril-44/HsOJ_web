<script setup lang="ts">
import { useNotificationMessage } from '../shared/notifications/notifications'
import { computed, onMounted, ref } from 'vue'
import { contestApi } from '../features/contest/api'
import type {
  ContestRules,
} from '../features/contest/types'
import { getApiErrorMessage } from '../shared/api/http'
import { useDomain } from '../shared/domain/useDomain'
import { canCreateInDomainKind } from '../shared/domain/role-catalog'

/**
 * 比赛列表（域感知）：全域 /contests、团队 /team/:uuid/contests、
 * 个人 /personal/contests 复用同一页面。创建比赛 gated contest.create
 * + 域种类规则；比赛时间为本地时区展示。
 */
const { domainId, domainPath, kind, profile, can } = useDomain()

const items = ref<ContestRules[]>([])
const nextCursor = ref('')
const isLoading = ref(true)
const isLoadingMore = ref(false)
const errorMessage = useNotificationMessage('error')

const keyword = ref('')
const sort = ref<'createdAt' | 'startsAt'>('startsAt')
const order = ref<'asc' | 'desc'>('asc')

const canCreateContest = computed(
  () => can('contest.create') && canCreateInDomainKind(kind.value, 'contest.create'),
)
const hasMore = computed(() => nextCursor.value !== '')

async function load() {
  isLoading.value = true
  errorMessage.value = ''
  try {
    const result = await contestApi.list({
      q: keyword.value.trim() || undefined,
      sort: sort.value,
      order: order.value,
      domainId: domainId.value,
    })
    items.value = result.items
    nextCursor.value = result.nextCursor ?? ''
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    isLoading.value = false
  }
}

async function loadMore() {
  if (!nextCursor.value) return
  isLoadingMore.value = true
  try {
    const result = await contestApi.list({
      q: keyword.value.trim() || undefined,
      sort: sort.value,
      order: order.value,
      domainId: domainId.value,
      cursor: nextCursor.value,
    })
    items.value = [...items.value, ...result.items]
    nextCursor.value = result.nextCursor ?? ''
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    isLoadingMore.value = false
  }
}

function contestState(item: ContestRules): 'upcoming' | 'running' | 'ended' {
  const now = Date.now()
  if (now < new Date(item.startsAt).getTime()) return 'upcoming'
  if (now > new Date(item.endsAt).getTime()) return 'ended'
  return 'running'
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleString()
}

onMounted(load)
</script>

<template>
  <section class="page contests-page">
    <div class="page-heading">
      <div>
        <p class="eyebrow">
          {{
            kind === 'global'
              ? $t('domain.global')
              : kind === 'personal'
                ? $t('domain.personal')
                : `${$t('domain.team')} · ${profile?.name ?? ''}`
          }}
        </p>
        <h1>{{ $t('contest.list') }}</h1>
      </div>
      <RouterLink
        v-if="canCreateContest"
        class="primary"

        :to="domainPath('/contests/new')"
      >
        + {{ $t('contest.create') }}
      </RouterLink>
    </div>

    <!-- 创建比赛 -->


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
          maxlength="256"
        >
      </label>
      <label>
        {{ $t('common.sort') }}
        <select v-model="sort">
          <option value="startsAt">{{ $t('contest.startsAt') }}</option>
          <option value="createdAt">{{ $t('discussion.sortCreatedAt') }}</option>
        </select>
      </label>
      <label>
        {{ $t('common.order') }}
        <select v-model="order">
          <option value="asc">{{ $t('common.orderAsc') }}</option>
          <option value="desc">{{ $t('common.orderDesc') }}</option>
        </select>
      </label>
      <button
        class="secondary"
        type="submit"
      >
        {{ $t('common.search') }}
      </button>
    </form>

    <div
      v-if="isLoading"
      class="card status-card"
    >
      {{ $t('common.loading') }}
    </div>
    <div
      v-else-if="items.length === 0 && !errorMessage"
      class="card status-card"
    >
      {{ $t('common.empty') }}
    </div>

    <div
      v-else
      class="contest-card-list"
    >
      <RouterLink
        v-for="item in items"
        :key="item.id"
        class="card contest-card"
        :to="domainPath(`/contests/${item.id}`)"
      >
        <span class="contest-card-main">
          <span class="contest-card-name">
            {{ item.name }}
            <span
              v-if="item.visibility === 'global'"
              class="contest-badge contest-badge--global"
              :title="$t('contest.globalVisibility')"
            >🌐</span>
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
          <span class="contest-badge">{{ $t(`contest.format.${item.format}`) }}</span>
        </span>
      </RouterLink>
    </div>

    <button
      v-if="hasMore && !isLoading"
      class="secondary load-more"
      type="button"
      :disabled="isLoadingMore"
      @click="loadMore"
    >
      {{ $t('common.loadMore') }}
    </button>
  </section>
</template>

<style scoped>
.contests-page {
  display: flex;
  flex-direction: column;
  gap: 12px;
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
  gap: 10px;
}

.contest-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 14px 20px;
  text-decoration: none;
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

.load-more {
  align-self: center;
}
</style>
