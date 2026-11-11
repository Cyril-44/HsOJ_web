<script setup lang="ts">
import { useAuthStore } from '../features/auth/stores/auth'
const auth = useAuthStore()
import { computed, onMounted, watch } from 'vue'
import { useRoute } from 'vue-router'
import { contestApi } from '../features/contest/api'
import type { ContestRules } from '../features/contest/types'
import PaginationBar from '../shared/components/PaginationBar.vue'
import { useServerPagination } from '../shared/composables/useServerPagination'
import VerdictBadge from '../shared/components/VerdictBadge.vue'

/** 个人主页比赛：服务端分别查询创建和参加的比赛并分页。 */
const route = useRoute()
const userId = computed(() => route.params.id === 'mine' ? auth.user?.id ?? '' : String(route.params.id ?? ''))
const isSelf = computed(() => auth.user?.id === userId.value)

const createdPager = useServerPagination<ContestRules>({
  kind: 'contests',
  fetchPage: (page, pageSize) =>
    contestApi.list({ ownerId: userId.value, page, pageSize }),
})
const participatingPager = useServerPagination<ContestRules>({
  kind: 'contests',
  fetchPage: (page, pageSize) =>
    contestApi.list({ participantId: userId.value, page, pageSize }),
})
const created = createdPager.items,
  participating = participatingPager.items
const isLoading = computed(
  () => createdPager.isLoading.value || participatingPager.isLoading.value,
)
const participatingFailed = participatingPager.hasError
async function load() {
  await Promise.all([createdPager.load(1), participatingPager.load(1)])
}
watch(userId, load)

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
  <section class="page profile-contests">
    <div class="page-heading">
      <h1 v-if="!isSelf">
        {{
          isSelf
            ? $t('profile.tabs.contests')
            : $t('profile.tabs.other.contests')
        }}
      </h1>
      <h1 v-else class="sr-only">{{ $t('profile.tabs.contests') }}</h1>
      <RouterLink
        v-if="auth.user?.id === userId"
        class="primary"
        to="/personal/contests/new"
      >
        {{ $t('contest.create') }}
      </RouterLink>
    </div>

    <div
      v-if="isLoading"
      class="card status-card"
    >
      {{ $t('common.loading') }}
    </div>

    <template v-else>
      <div class="card">
        <h2>{{ $t('profile.contests.created') }}</h2>
        <button
          v-if="createdPager.hasError.value"
          type="button"
          class="secondary"
          @click="createdPager.load(createdPager.page.value)"
        >
          {{ $t('common.retry') }}
        </button>
        <p
          v-else-if="created.length === 0"
          class="muted"
        >
          {{ $t('common.empty') }}
        </p>
        <RouterLink
          v-for="item in created"
          :key="item.id"
          class="creation-row"
          :to="`/contests/${item.id}`"
        >
          <span>{{ item.name }}</span>
          <span class="muted">{{ formatTime(item.startsAt) }}</span>
          <VerdictBadge
            size="sm"
            :verdict="
              contestState(item) === 'running' ? 'accepted' : contestState(item)
            "
            :status="null"
          />
        </RouterLink>
        <PaginationBar
          :page="createdPager.page.value"
          :pages="createdPager.pageCount.value"
          :total="createdPager.total.value"
          @update:page="createdPager.go"
        />
      </div>

      <div class="card">
        <h2>{{ $t('profile.contests.participating') }}</h2>
        <p
          v-if="participatingFailed"
          class="muted"
        >
          <button
            type="button"
            class="secondary"
            @click="participatingPager.load(participatingPager.page.value)"
          >
            {{ $t('common.retry') }}
          </button>
        </p>
        <p
          v-else-if="participating.length === 0"
          class="muted"
        >
          {{ $t('common.empty') }}
        </p>
        <RouterLink
          v-for="item in participating"
          :key="item.id"
          class="creation-row"
          :to="`/contests/${item.id}`"
        >
          <span>{{ item.name }}</span>
          <span class="muted">{{ formatTime(item.startsAt) }}</span>
        </RouterLink>
        <PaginationBar
          :page="participatingPager.page.value"
          :pages="participatingPager.pageCount.value"
          :total="participatingPager.total.value"
          @update:page="participatingPager.go"
        />
      </div>
    </template>
  </section>
</template>

<style scoped>
.profile-contests {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.creation-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 16px;
  text-decoration: none;
  border-bottom: 1px solid color-mix(in srgb, currentColor 8%, transparent);
}

.creation-row span:nth-child(2) {
  flex: 1;
}

.creation-row:last-child {
  border-bottom: none;
}

.creation-row:hover {
  background: color-mix(in srgb, currentColor 4%, transparent);
}
</style>
