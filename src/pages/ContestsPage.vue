<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { contestApi } from '../features/contest/api'
import type {
  ContestFormat,
  ContestRules,
} from '../features/contest/types'
import { getApiErrorMessage } from '../shared/api/http'
import { useDomain } from '../shared/domain/useDomain'
import { canCreateInDomainKind } from '../shared/domain/role-catalog'
import { ensureRecaptchaV3Token } from '../shared/domain/useRecaptcha'

/**
 * 比赛列表（域感知）：全域 /contests、团队 /team/:uuid/contests、
 * 个人 /personal/contests 复用同一页面。创建比赛 gated contest.create
 * + 域种类规则；比赛时间为本地时区展示。
 */
const router = useRouter()
const { t } = useI18n()
const { domainId, apiDomainId, domainPath, kind, profile, can } = useDomain()

const items = ref<ContestRules[]>([])
const nextCursor = ref('')
const isLoading = ref(true)
const isLoadingMore = ref(false)
const errorMessage = ref('')

const keyword = ref('')
const sort = ref<'createdAt' | 'startsAt'>('startsAt')
const order = ref<'asc' | 'desc'>('asc')

const isCreateOpen = ref(false)
const isCreating = ref(false)
const createError = ref('')
const form = ref({
  name: '',
  format: 'fully_open' as ContestFormat,
  startsAt: '',
  endsAt: '',
  freezeMinutes: 60,
  penaltyMinutes: 20,
  problemsText: '',
})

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

/** 题目清单文本（每行 `A problem-slug`）→ problems 数组。 */
function parseProblems(): Array<{ label: string; problemSlug: string }> {
  return form.value.problemsText
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [label, ...rest] = line.split(/\s+/)
      return { label, problemSlug: rest.join(' ') }
    })
    .filter((item) => item.label && item.problemSlug)
}

async function createContest() {
  const problems = parseProblems()
  if (!form.value.name.trim() || !form.value.startsAt || !form.value.endsAt) {
    createError.value = t('contest.formRequired')
    return
  }
  if (problems.length === 0) {
    createError.value = t('contest.problemsRequired')
    return
  }
  isCreating.value = true
  createError.value = ''
  try {
    await ensureRecaptchaV3Token('contest_submission')
    const created = await contestApi.create({
      domainId: apiDomainId.value,
      name: form.value.name.trim(),
      format: form.value.format,
      startsAt: new Date(form.value.startsAt).toISOString(),
      endsAt: new Date(form.value.endsAt).toISOString(),
      freezeMinutes: form.value.freezeMinutes,
      penaltyMinutes: form.value.penaltyMinutes,
      problems,
    })
    await router.push(domainPath(`/contests/${created.id}`))
  } catch (error: unknown) {
    createError.value = getApiErrorMessage(error)
  } finally {
    isCreating.value = false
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
      <button
        v-if="canCreateContest"
        class="primary"
        type="button"
        @click="isCreateOpen = !isCreateOpen"
      >
        + {{ $t('contest.create') }}
      </button>
    </div>

    <p
      v-if="errorMessage"
      class="error-message card"
    >
      {{ errorMessage }}
    </p>

    <!-- 创建比赛 -->
    <form
      v-if="isCreateOpen"
      class="card contest-create-form"
      @submit.prevent="createContest"
    >
      <h2>{{ $t('contest.create') }}</h2>
      <label>
        {{ $t('contest.name') }}
        <input
          v-model="form.name"
          maxlength="128"
          required
        >
      </label>
      <div class="contest-form-grid">
        <label>
          {{ $t('contest.formatLabel') }}
          <select v-model="form.format">
            <option value="fully_open">fully_open · {{ $t('contest.format.fully_open') }}</option>
            <option value="acm">acm · {{ $t('contest.format.acm') }}</option>
            <option value="noi">noi · {{ $t('contest.format.noi') }}</option>
            <option value="csp">csp · {{ $t('contest.format.csp') }}</option>
          </select>
        </label>
        <label>
          {{ $t('contest.freezeMinutes') }}
          <input
            v-model.number="form.freezeMinutes"
            type="number"
            min="0"
          >
        </label>
        <label>
          {{ $t('contest.penaltyMinutes') }}
          <input
            v-model.number="form.penaltyMinutes"
            type="number"
            min="0"
          >
        </label>
      </div>
      <div class="contest-form-grid">
        <label>
          {{ $t('contest.startsAt') }}
          <input
            v-model="form.startsAt"
            type="datetime-local"
            required
          >
        </label>
        <label>
          {{ $t('contest.endsAt') }}
          <input
            v-model="form.endsAt"
            type="datetime-local"
            required
          >
        </label>
      </div>
      <label>
        {{ $t('contest.problems') }}
        <textarea
          v-model="form.problemsText"
          rows="4"
          class="mono"
          :placeholder="$t('contest.problemsPlaceholder')"
        />
      </label>
      <p
        v-if="createError"
        class="error-message"
      >
        {{ createError }}
      </p>
      <button
        class="primary"
        type="submit"
        :disabled="isCreating"
      >
        {{ $t('common.create') }}
      </button>
    </form>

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
