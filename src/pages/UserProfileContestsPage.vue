<script setup lang="ts">
import { useAuthStore } from '../features/auth/stores/auth'
const auth = useAuthStore()
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { contestApi } from '../features/contest/api'
import { virtualContestPath } from '../features/contest/rules'
import type { ContestRules, VirtualParticipation } from '../features/contest/types'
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
const activeVirtuals = ref<VirtualParticipation[]>([])
const loadingVirtuals = ref(false)
const now = ref(Date.now())
let clockTimer = 0
const participatingFailed = participatingPager.hasError
async function load() {
  const tasks: Promise<unknown>[] = [
    createdPager.load(1),
    participatingPager.load(1),
  ]
  if (isSelf.value && auth.user?.id) {
    loadingVirtuals.value = true
    tasks.push(
      contestApi
        .listVirtuals({ status: 'active' })
        .then((res) => {
          activeVirtuals.value = res.items
        })
        .catch(() => {
          activeVirtuals.value = []
        })
        .finally(() => {
          loadingVirtuals.value = false
        }),
    )
  } else {
    activeVirtuals.value = []
  }
  await Promise.all(tasks)
}
watch(userId, load)

function virtualCountdown(item: VirtualParticipation): string {
  const targetMs =
    item.status === 'upcoming'
      ? Date.parse(item.startsAt)
      : Date.parse(item.endsAt)
  const diffSec = Math.max(0, Math.floor((targetMs - now.value) / 1000))
  const h = Math.floor(diffSec / 3600)
  const m = Math.floor((diffSec % 3600) / 60)
  const s = diffSec % 60
  return [h, m, s].map((v) => String(v).padStart(2, '0')).join(':')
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

onMounted(() => {
  void load()
  clockTimer = window.setInterval(() => {
    now.value = Date.now()
  }, 1000)
})
onBeforeUnmount(() => {
  window.clearInterval(clockTimer)
})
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

    <template v-if="isLoading" />

    <template v-else>
      <div v-if="isSelf" class="card virtual-profile-card">
        <h2>{{ $t('profile.contests.virtualRunning') }}</h2>
        <p v-if="!loadingVirtuals && activeVirtuals.length === 0" class="muted empty-virtual">
          {{ $t('profile.contests.virtualEmpty') }}
        </p>
        <RouterLink
          v-for="vp in activeVirtuals"
          :key="vp.id"
          class="creation-row virtual-row"
          :to="virtualContestPath(vp.contestId, vp.id)"
        >
          <span class="virtual-row-name">
            <strong>{{ vp.contestName }}</strong>
            <small class="muted">
              {{ $t(`contest.format.${vp.contestFormat}`) }} ·
              {{ formatTime(vp.startsAt) }} ~ {{ formatTime(vp.endsAt) }}
            </small>
          </span>
          <span class="virtual-row-status">
            <span class="virtual-badge">
              {{ $t(`contest.virtual.status.${vp.status}`) }}
            </span>
            <span class="mono muted">{{ virtualCountdown(vp) }}</span>
            <span class="enter-link">{{ $t('contest.virtual.enterActive') }} →</span>
          </span>
        </RouterLink>
      </div>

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
.empty-virtual {
  padding: 0 16px 12px;
  margin: 0;
}
.virtual-row-name {
  display: grid;
  gap: 2px;
  flex: 1;
}
.virtual-row-status {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.virtual-badge {
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 0.76rem;
  font-weight: 600;
  color: var(--primary);
  background: color-mix(in srgb, var(--primary) 12%, transparent);
}
.enter-link {
  color: var(--primary);
  font-weight: 600;
  font-size: 0.88rem;
}
</style>
