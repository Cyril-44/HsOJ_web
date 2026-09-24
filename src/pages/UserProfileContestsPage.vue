<script setup lang="ts">
import { useAuthStore } from '../features/auth/stores/auth'
const auth = useAuthStore()
import { useNotificationMessage } from '../shared/notifications/notifications'
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { contestApi } from '../features/contest/api'
import type { ContestRules } from '../features/contest/types'
import VerdictBadge from '../shared/components/VerdictBadge.vue'
import { getApiErrorMessage } from '../shared/api/http'

/**
 * 个人主页 · 我的比赛：两个子列表——「我放出的」（ownerId，客户端按
 * createdBy 兜底）与「我参加的」（participantId，designed 契约；
 * 后端参数未上线时该子列表展示等待提示）。
 */
const route = useRoute()
const userId = computed(() => String(route.params.id ?? ''))
const isSelf = computed(() => auth.user?.id === userId.value)

const created = ref<ContestRules[]>([])
const participating = ref<ContestRules[]>([])
const isLoading = ref(true)
const errorMessage = useNotificationMessage('error')
/** participantId 参数不被后端识别（返回全量）时置 true。 */
const participatingUnsupported = ref(false)

async function load() {
  isLoading.value = true
  errorMessage.value = ''
  try {
    const createdResult = await contestApi.list({ ownerId: userId.value })
    created.value = createdResult.items.filter(
      (item) => item.createdBy === userId.value,
    )
    // 「我参加的」无法客户端兜底（成员身份只有服务端知道）：
    // 端点未实现（参数被忽略/报错）时显示等待后端提示。
    try {
      const joinedResult = await contestApi.list({ participantId: userId.value })
      participating.value = joinedResult.items
    } catch {
      participatingUnsupported.value = true
    }
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    isLoading.value = false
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
  <section class="page profile-contests">
    <div class="page-heading">
      <h1>
        {{
          isSelf
            ? $t('profile.tabs.contests')
            : $t('profile.tabs.other.contests')
        }}
      </h1>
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
        <p
          v-if="created.length === 0"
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
            :verdict="contestState(item) === 'running' ? 'accepted' : contestState(item)"
            :status="null"
          />
        </RouterLink>
      </div>

      <div class="card">
        <h2>{{ $t('profile.contests.participating') }}</h2>
        <p
          v-if="participatingUnsupported"
          class="muted"
        >
          {{ $t('profile.contests.participatingPending') }}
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
