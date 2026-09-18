<script setup lang="ts">
import { useNotificationMessage } from '../shared/notifications/notifications'
import { computed, onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { postApi } from '../features/article/api'
import type {
  PostListItem,
  PostVisibility,
} from '../features/article/types'
import PermissionGuard from '../shared/components/PermissionGuard.vue'
import { getApiErrorMessage } from '../shared/api/http'
import { useDomain } from '../shared/domain/useDomain'

/**
 * 博客列表（域感知）：全域 /blogs 与团队 /team/:uuid/blogs 复用。
 * 支持 markdown 关键词搜索、排序、可见性筛选与游标分页。
 */
const { domainId, domainPath, isGlobal, profile } = useDomain()
/** 公开性由归属域推导（全域=public、团队=domain、个人=private），不可选择。 */

const items = ref<PostListItem[]>([])
const nextCursor = ref('')
const isLoading = ref(true)
const isLoadingMore = ref(false)
const errorMessage = useNotificationMessage('error')

const keyword = ref('')
const sort = ref<'createdAt' | 'updatedAt' | 'title'>('createdAt')
const order = ref<'asc' | 'desc'>('desc')
const visibility = ref<PostVisibility | 'all'>('all')

const hasMore = computed(() => nextCursor.value !== '')


const visibilityLabels: Record<PostVisibility, string> = {
  public: 'blog.visibilityPublic',
  domain: 'blog.visibilityDomain',
  private: 'blog.visibilityPrivate',
}

async function load() {
  isLoading.value = true
  errorMessage.value = ''
  try {
    const result = await postApi.list({
      q: keyword.value.trim() || undefined,
      sort: sort.value,
      order: order.value,
      domainId: domainId.value,
      visibility: visibility.value === 'all' ? undefined : visibility.value,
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
    const result = await postApi.list({
      q: keyword.value.trim() || undefined,
      sort: sort.value,
      order: order.value,
      domainId: domainId.value,
      visibility: visibility.value === 'all' ? undefined : visibility.value,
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


function formatTime(iso: string): string {
  return new Date(iso).toLocaleDateString()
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
        <h1>{{ $t('blog.title') }}</h1>
      </div>
      <PermissionGuard permission="blog.create">
        <RouterLink
          class="primary"

          :to="domainPath('/blogs/new')"
        >
          {{ $t('blog.newPost') }}
        </RouterLink>
        <template #fallback>
          <span />
        </template>
      </PermissionGuard>
    </div>

    <!-- 发布博客 -->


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
          :placeholder="$t('blog.searchPlaceholder')"
        >
      </label>
      <label>
        {{ $t('common.sort') }}
        <select v-model="sort">
          <option value="createdAt">{{ $t('discussion.sortCreatedAt') }}</option>
          <option value="updatedAt">{{ $t('discussion.sortUpdatedAt') }}</option>
          <option value="title">{{ $t('blog.sortTitle') }}</option>
        </select>
      </label>
      <label>
        {{ $t('common.order') }}
        <select v-model="order">
          <option value="desc">{{ $t('common.orderDesc') }}</option>
          <option value="asc">{{ $t('common.orderAsc') }}</option>
        </select>
      </label>
      <label>
        {{ $t('blog.visibility') }}
        <select v-model="visibility">
          <option value="all">{{ $t('problem.all') }}</option>
          <option value="public">{{ $t('blog.visibilityPublic') }}</option>
          <option value="domain">{{ $t('blog.visibilityDomain') }}</option>
          <option value="private">{{ $t('blog.visibilityPrivate') }}</option>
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
      class="card blog-list"
    >
      <RouterLink
        v-for="item in items"
        :key="item.id"
        class="blog-row"
        :to="domainPath(`/blogs/${item.slug}`)"
      >
        <span class="blog-row-main">
          <span class="blog-row-title">{{ item.title }}</span>
          <span class="muted blog-row-meta">
            {{ item.authorDisplayName ?? item.authorId.slice(0, 8) }} ·
            {{ formatTime(item.createdAt) }} ·
            {{ $t('blog.commentCount', { n: item.commentCount ?? 0 }) }}
          </span>
        </span>
        <span class="blog-row-badges">
          <span
            v-if="item.moderationState !== 'published'"
            class="blog-badge blog-badge--muted"
          >{{ $t(`moderation.${item.moderationState}`) }}</span>
          <span
            v-if="item.visibility !== 'public'"
            class="blog-badge"
          >{{ $t(visibilityLabels[item.visibility]) }}</span>
          <span class="mono blog-slug">{{ item.slug }}</span>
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
.blog-ownership-notice {
  font-size: 13px;
  padding: 10px 14px;
  border-radius: 8px;
  background: color-mix(in srgb, #4c6ef5 8%, transparent);
  border: 1px dashed color-mix(in srgb, #4c6ef5 35%, transparent);
}

.blog-new-form {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.blog-form-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}

.blog-new-form label {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 14px;
}

.blog-list {
  display: flex;
  flex-direction: column;
}

.blog-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 12px 16px;
  text-decoration: none;
  border-bottom: 1px solid color-mix(in srgb, currentColor 8%, transparent);
}

.blog-row:last-child {
  border-bottom: none;
}

.blog-row:hover {
  background: color-mix(in srgb, currentColor 4%, transparent);
}

.blog-row-main {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.blog-row-title {
  font-weight: 550;
}

.blog-row-meta {
  font-size: 13px;
}

.blog-row-badges {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
}

.blog-badge {
  padding: 1px 8px;
  border-radius: 999px;
  border: 1px solid color-mix(in srgb, currentColor 25%, transparent);
}

.blog-badge--muted {
  color: #b8860b;
}

.blog-slug {
  opacity: 0.6;
}

.load-more {
  align-self: center;
  margin-top: 8px;
}
</style>
