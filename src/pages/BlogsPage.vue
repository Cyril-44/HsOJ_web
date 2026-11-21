<script setup lang="ts">
import { useNotificationMessage } from '../shared/notifications/notifications'
import { onMounted, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { postApi } from '../features/article/api'
import type { PostListItem, PostVisibility } from '../features/article/types'
import PermissionGuard from '../shared/components/PermissionGuard.vue'
import { getApiErrorMessage } from '../shared/api/http'
import { useWorkspace } from '../shared/domain/useWorkspace'
import { useServerPagination } from '../shared/composables/useServerPagination'
import { useDebouncedSearch } from '../shared/composables/useDebouncedSearch'
import { useAuthStore } from '../features/auth/stores/auth'
import PaginationBar from '../shared/components/PaginationBar.vue'
import SearchPanel from '../shared/components/SearchPanel.vue'
import DirectoryPanel from '../shared/components/DirectoryPanel.vue'
import { localDateRange } from '../shared/utils/date-range'

/** 博客目录：全域与团队复用；搜索、可见性、排序和分页由服务端完成。 */
const { teamId, workspacePath, isTeamWorkspace, isPersonalWorkspace } =
  useWorkspace()
/** 公开性由归属域推导（全域=public、团队=domain、个人=private），不可选择。 */

const errorMessage = useNotificationMessage('error')

const auth = useAuthStore()
const keyword = ref('')
const sort = ref<'createdAt' | 'updatedAt' | 'title'>('createdAt')
const order = ref<'asc' | 'desc'>('desc')
const visibility = ref<PostVisibility | 'all'>('all')
const dateFrom = ref('')
const dateThrough = ref('')
const invalidDateRange = ref(false)

const visibilityLabels: Record<PostVisibility, string> = {
  public: 'blog.visibilityPublic',
  domain: 'blog.visibilityDomain',
  private: 'blog.visibilityPrivate',
}

const {
  items,
  isLoading,
  page,
  pageCount,
  total,
  go,
  load: loadPage,
} = useServerPagination<PostListItem>({
  kind: 'blogs',
  fetchPage: (page, pageSize) =>
    postApi
      .list({
        q: keyword.value.trim() || undefined,
        sort: sort.value,
        order: order.value,
        teamId: isTeamWorkspace.value ? teamId.value : undefined,
        authorId: isPersonalWorkspace.value ? auth.user?.id : undefined,
        visibility: visibility.value === 'all' ? undefined : visibility.value,
        ...localDateRange(dateFrom.value, dateThrough.value),
        page,
        pageSize,
      })
      .then((result) => {
        errorMessage.value = ''
        return result
      })
      .catch((cause) => {
        errorMessage.value = getApiErrorMessage(cause)
        throw cause
      }),
})
function load() {
  if (!dateRangeIsValid()) return
  pendingSearch.cancel()
  errorMessage.value = ''
  return loadPage(1)
}
function dateRangeIsValid() {
  invalidDateRange.value =
    Boolean(dateFrom.value && dateThrough.value) &&
    dateFrom.value > dateThrough.value
  return !invalidDateRange.value
}
const pendingSearch = useDebouncedSearch(keyword, 300, () => {
  if (dateRangeIsValid()) void loadPage(1)
})
function goToPage(target: number) {
  if (dateRangeIsValid()) void go(target)
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleDateString()
}

watch([sort, order, visibility, teamId], () => void load())
onMounted(load)
</script>

<template>
  <section class="page">
    <div class="page-heading">
      <div>
        <h1>{{ $t('blog.title') }}</h1>
      </div>
      <PermissionGuard permission="blog.create">
        <RouterLink class="primary" :to="workspacePath('/blogs/new')">
          {{ $t('blog.newPost') }}
        </RouterLink>
        <template #fallback>
          <span />
        </template>
      </PermissionGuard>
    </div>

    <!-- 发布博客 -->

    <!-- 筛选 -->
    <DirectoryPanel>
      <template #filters>
        <SearchPanel embedded @submit="load">
          <template #above>
            <label>
              {{ $t('blog.visibility') }}
              <select v-model="visibility">
                <option value="all">{{ $t('problem.all') }}</option>
                <option value="public">
                  {{ $t('blog.visibilityPublic') }}
                </option>
                <option value="domain">
                  {{ $t('blog.visibilityDomain') }}
                </option>
                <option value="private">
                  {{ $t('blog.visibilityPrivate') }}
                </option>
              </select>
            </label>
          </template>
          <template #search>
            <input
              v-model="keyword"
              type="search"
              maxlength="256"
              :aria-label="$t('common.search')"
              :placeholder="$t('blog.searchPlaceholder')"
            />
            <button class="primary" type="submit">
              {{ $t('common.search') }}
            </button>
          </template>
          <template #below>
            <label>
              {{ $t('common.sort') }}
              <select v-model="sort">
                <option value="createdAt">
                  {{ $t('discussion.sortCreatedAt') }}
                </option>
                <option value="updatedAt">
                  {{ $t('discussion.sortUpdatedAt') }}
                </option>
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
              <span>{{ $t('directoryFilters.from') }}</span>
              <input v-model="dateFrom" type="date" />
            </label>
            <label>
              <span>{{ $t('directoryFilters.through') }}</span>
              <input v-model="dateThrough" type="date" />
            </label>
            <p
              v-if="invalidDateRange"
              class="directory-filter-error"
              role="alert"
            >
              {{ $t('directoryFilters.invalidDateRange') }}
            </p>
          </template>
        </SearchPanel>
      </template>

      <div v-if="isLoading" class="card status-card">
        {{ $t('common.loading') }}
      </div>
      <div
        v-else-if="items.length === 0 && !errorMessage"
        class="card status-card"
      >
        {{ $t('common.empty') }}
      </div>

      <div v-else class="card blog-list">
        <RouterLink
          v-for="item in items"
          :key="item.id"
          class="blog-row"
          :to="workspacePath(`/blogs/${item.slug}`)"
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
            <span v-if="item.isPinned" class="blog-badge">{{
              $t('blog.pinned')
            }}</span>
            <span v-if="item.commentsLocked" class="blog-badge">{{
              $t('blog.commentsLocked')
            }}</span>
            <span
              v-if="item.moderationState !== 'published'"
              class="blog-badge blog-badge--muted"
              >{{ $t(`moderation.${item.moderationState}`) }}</span
            >
            <span v-if="item.visibility !== 'public'" class="blog-badge">{{
              $t(visibilityLabels[item.visibility])
            }}</span>
            <span class="mono blog-slug">{{ item.slug }}</span>
          </span>
        </RouterLink>
      </div>

      <PaginationBar
        :page="page"
        :pages="pageCount"
        :total="total"
        @update:page="goToPage"
      />
    </DirectoryPanel>
  </section>
</template>

<style scoped>
.directory-filter-error {
  flex-basis: 100%;
  margin: 0;
  color: var(--danger);
  font-size: 0.8125rem;
}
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
</style>
