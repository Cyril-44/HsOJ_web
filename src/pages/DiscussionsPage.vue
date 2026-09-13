<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { discussionApi } from '../features/discussion/api'
import type { DiscussionListItem } from '../features/discussion/types'
import MarkdownEditor from '../shared/components/MarkdownEditor.vue'
import { getApiErrorMessage } from '../shared/api/http'
import { useDomain } from '../shared/domain/useDomain'
import { canCreateInDomainKind } from '../shared/domain/role-catalog'
import { ensureRecaptchaV3Token } from '../shared/domain/useRecaptcha'

/**
 * 讨论区列表（域感知）：全域 /discussions 与团队 /team/:uuid/discussions
 * 复用同一页面，domainId 从 useDomain() 解构并作为列表过滤条件。
 * 置顶帖由服务端浮动到顶部，前端只渲染 📌 标记。
 */
const router = useRouter()
const { domainId, apiDomainId, domainPath, isGlobal, profile, kind, can } = useDomain()

/** 双重门控：权限位 + 域种类规则（个人域禁止讨论）。 */
const canCreateThread = computed(
  () => can('discussion.create') && canCreateInDomainKind(kind.value, 'discussion.create'),
)

const items = ref<DiscussionListItem[]>([])
const nextCursor = ref('')
const isLoading = ref(true)
const isLoadingMore = ref(false)
const errorMessage = ref('')

const keyword = ref('')
const sort = ref<'createdAt' | 'updatedAt' | 'floorCount'>('createdAt')
const order = ref<'asc' | 'desc'>('desc')

const isNewThreadOpen = ref(false)
const newTitle = ref('')
const newBody = ref('')
const isCreating = ref(false)
const createError = ref('')

const hasMore = computed(() => nextCursor.value !== '')

async function load() {
  isLoading.value = true
  errorMessage.value = ''
  try {
    const result = await discussionApi.list({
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
    const result = await discussionApi.list({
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

async function createThread() {
  if (!newTitle.value.trim() || !newBody.value.trim()) {
    createError.value = 'discussion.formRequired'
    return
  }
  isCreating.value = true
  createError.value = ''
  try {
    await ensureRecaptchaV3Token('discussion_publish')
    const result = await discussionApi.create({
      domainId: apiDomainId.value,
      title: newTitle.value.trim(),
      body: newBody.value,
    })
    await router.push(domainPath(`/discussions/${result.discussion.id}`))
  } catch (error: unknown) {
    createError.value = getApiErrorMessage(error)
  } finally {
    isCreating.value = false
  }
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleDateString()
}

const { t: i18nT } = useI18n()

/** 错误可能是 i18n key（表单校验）或后端原文，按前缀区分展示。 */
function displayError(value: string): string {
  return value.startsWith('discussion.') ? i18nT(value) : value
}

onMounted(load)
</script>

<template>
  <section class="page">
    <div class="page-heading">
      <div>
        <p class="eyebrow">
          {{ isGlobal ? $t('domain.global') : `${$t('domain.team')} · ${profile?.name ?? ''}` }}
        </p>
        <h1>{{ $t('discussion.title') }}</h1>
      </div>
      <button
        v-if="canCreateThread"
        class="primary"
        type="button"
        @click="isNewThreadOpen = !isNewThreadOpen"
      >
        {{ $t('discussion.newThread') }}
      </button>
    </div>

    <p
      v-if="errorMessage"
      class="error-message card"
    >
      {{ errorMessage }}
    </p>

    <!-- 发新帖 -->
    <form
      v-if="isNewThreadOpen"
      class="card discussion-new-form"
      @submit.prevent="createThread"
    >
      <h2>{{ $t('discussion.newThread') }}</h2>
      <label>
        {{ $t('discussion.threadTitle') }}
        <input
          v-model="newTitle"
          maxlength="200"
          required
        >
      </label>
      <div class="editor-field">
        <div class="field-label">
          {{ $t('discussion.opBody') }}
        </div>
        <MarkdownEditor v-model="newBody" />
      </div>
      <p
        v-if="createError"
        class="error-message"
      >
        {{ displayError(createError) }}
      </p>
      <div class="button-row">
        <button
          class="primary"
          type="submit"
          :disabled="isCreating"
        >
          {{ $t('discussion.publishThread') }}
        </button>
      </div>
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
          :placeholder="$t('discussion.searchPlaceholder')"
        >
      </label>
      <label>
        {{ $t('common.sort') }}
        <select v-model="sort">
          <option value="createdAt">{{ $t('discussion.sortCreatedAt') }}</option>
          <option value="updatedAt">{{ $t('discussion.sortUpdatedAt') }}</option>
          <option value="floorCount">{{ $t('discussion.sortFloorCount') }}</option>
        </select>
      </label>
      <label>
        {{ $t('common.order') }}
        <select v-model="order">
          <option value="desc">{{ $t('common.orderDesc') }}</option>
          <option value="asc">{{ $t('common.orderAsc') }}</option>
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
      class="card discussion-list"
    >
      <RouterLink
        v-for="item in items"
        :key="item.id"
        class="discussion-row"
        :to="domainPath(`/discussions/${item.id}`)"
      >
        <span class="discussion-title">
          <span
            v-if="item.isPinned"
            class="discussion-badge discussion-badge--pin"
            :title="$t('discussion.pinned')"
          >📌</span>
          <span
            v-if="item.isLocked"
            class="discussion-badge"
            :title="$t('discussion.locked')"
          >🔒</span>
          <span
            v-if="item.moderationState !== 'published'"
            class="discussion-badge discussion-badge--muted"
          >{{ $t(`moderation.${item.moderationState}`) }}</span>
          {{ item.title }}
        </span>
        <span class="muted discussion-meta">
          {{ item.authorDisplayName ?? item.authorId.slice(0, 8) }} ·
          {{ formatTime(item.createdAt) }} ·
          {{ $t('discussion.floorCount', { n: item.floorCount }) }}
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
.discussion-new-form {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.discussion-new-form label {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 14px;
}

.discussion-list {
  display: flex;
  flex-direction: column;
}

.discussion-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 12px 16px;
  text-decoration: none;
  border-bottom: 1px solid color-mix(in srgb, currentColor 8%, transparent);
}

.discussion-row:last-child {
  border-bottom: none;
}

.discussion-row:hover {
  background: color-mix(in srgb, currentColor 4%, transparent);
}

.discussion-title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-weight: 550;
}

.discussion-badge--muted {
  font-size: 12px;
  color: #b8860b;
}

.discussion-meta {
  font-size: 13px;
  white-space: nowrap;
}

.load-more {
  align-self: center;
  margin-top: 8px;
}
</style>
