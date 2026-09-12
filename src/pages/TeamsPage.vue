<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { teamApi } from '../features/team/api'
import type {
  TeamListScope,
  TeamProfile,
} from '../features/team/types'
import { useAuthStore } from '../features/auth/stores/auth'
import { useDomainStore } from '../shared/domain/stores/domain'
import { getApiErrorMessage } from '../shared/api/http'

/**
 * 团队列表页：全宽团队卡片（名称 / 图标 / 签名 / 灰色 UUID），
 * 右上角「添加团队」，顶部三选一显示范围（圆形勾选框）。
 * scope 筛选为 designed 契约：后端参数上线前由前端兜底过滤
 * （owned 按 ownerId 精确判断；joined 优先用 isMember 标志）。
 */
const router = useRouter()
const { t: t_display } = useI18n()
const auth = useAuthStore()
const domainStore = useDomainStore()

const teams = ref<TeamProfile[]>([])
const scope = ref<TeamListScope>('all')
const keyword = ref('')
const isLoading = ref(true)
const errorMessage = ref('')
const actionMessage = ref('')

const isCreateOpen = ref(false)
const newName = ref('')
const newDescription = ref('')
const newIsPublic = ref(true)
const isCreating = ref(false)
const createError = ref('')

const SCOPES: Array<{ value: TeamListScope; labelKey: string }> = [
  { value: 'all', labelKey: 'team.scope.all' },
  { value: 'joined', labelKey: 'team.scope.joined' },
  { value: 'owned', labelKey: 'team.scope.owned' },
]

const myUserId = computed(() => auth.user?.id ?? '')

const filteredTeams = computed(() => {
  let list = teams.value
  if (scope.value === 'owned') {
    list = list.filter(
      (team) => team.isOwner || team.ownerId === myUserId.value,
    )
  } else if (scope.value === 'joined') {
    list = list.filter(
      (team) =>
        team.isMember === true ||
        (team.isMember === undefined &&
          domainStore.membershipOf(team.id, myUserId.value)?.role !== undefined &&
          domainStore.membershipOf(team.id, myUserId.value)?.role !== 'guest'),
    )
  }
  const text = keyword.value.trim().toLowerCase()
  if (text) {
    list = list.filter(
      (team) =>
        team.name.toLowerCase().includes(text) ||
        (team.description ?? '').toLowerCase().includes(text),
    )
  }
  return list
})

async function loadTeams() {
  isLoading.value = true
  errorMessage.value = ''
  try {
    teams.value = (await teamApi.list()).items
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    isLoading.value = false
  }
}

async function createTeam() {
  if (!newName.value.trim()) {
    createError.value = String(t_display('team.nameRequired'))
    return
  }
  isCreating.value = true
  createError.value = ''
  try {
    const team = await teamApi.create(newName.value.trim(), {
      description: newDescription.value.trim() || undefined,
      isPublic: newIsPublic.value,
    })
    actionMessage.value = String(t_display('team.created'))
    isCreateOpen.value = false
    newName.value = ''
    newDescription.value = ''
    await router.push(`/team/${team.id}/home`)
  } catch (error: unknown) {
    createError.value = getApiErrorMessage(error)
  } finally {
    isCreating.value = false
  }
}

function initials(name: string): string {
  return name.slice(0, 1).toUpperCase()
}

onMounted(loadTeams)
</script>

<template>
  <section class="page teams-page">
    <div class="page-heading">
      <div>
        <p class="eyebrow">
          {{ $t('domain.team') }}
        </p>
        <h1>{{ $t('team.title') }}</h1>
      </div>
      <button
        class="primary"
        type="button"
        @click="isCreateOpen = !isCreateOpen"
      >
        + {{ $t('team.add') }}
      </button>
    </div>

    <p
      v-if="errorMessage"
      class="error-message card"
    >
      {{ errorMessage }}
    </p>
    <p
      v-if="actionMessage"
      class="success-message card"
    >
      {{ actionMessage }}
    </p>

    <!-- 创建团队 -->
    <form
      v-if="isCreateOpen"
      class="card team-create-form"
      @submit.prevent="createTeam"
    >
      <label>
        {{ $t('team.name') }}
        <input
          v-model="newName"
          maxlength="128"
          required
        >
      </label>
      <label>
        {{ $t('team.signature') }}
        <input
          v-model="newDescription"
          maxlength="2048"
          :placeholder="$t('team.signaturePlaceholder')"
        >
      </label>
      <label class="checkbox-label">
        <input
          v-model="newIsPublic"
          type="checkbox"
        >
        {{ $t('team.isPublic') }}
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

    <!-- 显示范围：一行三块，圆形勾选框 -->
    <div class="card team-scope-bar">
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
      <label class="team-scope-search">
        <span class="sr-only">{{ $t('common.search') }}</span>
        <input
          v-model="keyword"
          type="search"
          :placeholder="$t('common.search')"
        >
      </label>
    </div>

    <div
      v-if="isLoading"
      class="card status-card"
    >
      {{ $t('common.loading') }}
    </div>
    <div
      v-else-if="filteredTeams.length === 0"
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
        v-for="team in filteredTeams"
        :key="team.id"
        type="button"
        class="card team-card"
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
        >{{ initials(team.name) }}</span>
        <span class="team-card-main">
          <span class="team-card-name">
            {{ team.name }}
            <span
              v-if="team.isOwner || team.ownerId === myUserId"
              class="team-card-badge"
            >{{ $t('team.scope.ownedBadge') }}</span>
          </span>
          <span class="team-card-signature">
            {{ team.description || $t('team.noSignature') }}
          </span>
        </span>
        <span class="team-card-side">
          <span
            v-if="team.memberCount !== undefined"
            class="muted"
          >{{ $t('team.memberCount', { n: team.memberCount }) }}</span>
          <span class="team-card-uuid mono">{{ team.id }}</span>
        </span>
      </button>
    </div>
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

.team-scope-bar {
  display: flex;
  align-items: center;
  gap: 24px;
  padding: 12px 20px;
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

.team-scope-search input {
  width: 180px;
}

.team-scope-search {
  margin-left: auto;
}

.team-card-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.team-card {
  display: flex;
  align-items: center;
  gap: 16px;
  width: 100%;
  padding: 16px 20px;
  text-align: left;
  cursor: pointer;
  font: inherit;
  color: inherit;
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
</style>
