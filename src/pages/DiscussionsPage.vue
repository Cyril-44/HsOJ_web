<script setup lang="ts">
import { useNotificationMessage } from '../shared/notifications/notifications'
import { computed, ref, watch } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { discussionApi } from '../features/discussion/api'
import type { DiscussionListItem } from '../features/discussion/types'
import { getApiErrorMessage } from '../shared/api/http'
import { useWorkspace } from '../shared/domain/useWorkspace'
import { canCreateInWorkspace } from '../shared/domain/role-catalog'
import { useServerPagination } from '../shared/composables/useServerPagination'
import { useDebouncedSearch } from '../shared/composables/useDebouncedSearch'
import PaginationBar from '../shared/components/PaginationBar.vue'
import SearchPanel from '../shared/components/SearchPanel.vue'
import DirectoryPanel from '../shared/components/DirectoryPanel.vue'
import UserIdentity from '../shared/components/UserIdentity.vue'
import { localDateRange } from '../shared/utils/date-range'
import { parseProblemSlugQuery } from '../features/discussion/problem-query'

/**
 * 讨论区列表（域感知）：全域 /discussions 与团队 /team/:uuid/discussions
 * 复用同一页面，teamId 从显式 workspace 上下文取得并作为列表过滤条件。
 * 置顶帖由服务端浮动到顶部，前端只渲染 📌 标记；游标分页被拉全后
 * 转为客户端数字分页（25 则/页）。
 */
const { teamId, workspacePath, isTeamWorkspace, can } = useWorkspace()
const route = useRoute()

const problemSlug = computed(() => parseProblemSlugQuery(route.query.problem))

/** 双重门控：权限位 + 域种类规则（个人域禁止讨论）。 */
const canCreateThread = computed(
  () =>
    can('discussion.create') &&
    canCreateInWorkspace(
      isTeamWorkspace.value ? 'team' : 'site',
      'discussion.create',
    ),
)

const errorMessage = useNotificationMessage('error')

const keyword = ref('')
const sort = ref<'createdAt' | 'updatedAt' | 'floorCount'>('createdAt')
const order = ref<'asc' | 'desc'>('desc')
const dateFrom = ref('')
const dateThrough = ref('')
const invalidDateRange = ref(false)

const {
  items,
  isLoading,
  page,
  pageCount,
  total,
  go,
  load: loadPage,
} = useServerPagination<DiscussionListItem>({
  kind: 'discussions',
  fetchPage: (page, pageSize) =>
    discussionApi
      .list({
        q: keyword.value.trim() || undefined,
        sort: sort.value,
        order: order.value,
        teamId: isTeamWorkspace.value ? teamId.value : undefined,
        ...localDateRange(dateFrom.value, dateThrough.value),
        page,
        pageSize,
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
watch(
  problemSlug,
  (slug) => {
    pendingSearch.cancel()
    keyword.value = slug ? `【${slug}】` : ''
    void load()
  },
  { immediate: true, flush: 'sync' },
)
function goToPage(target: number) {
  if (dateRangeIsValid()) void go(target)
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleDateString()
}

/** 错误可能是 i18n key（表单校验）或后端原文，按前缀区分展示。 */

watch([sort, order, teamId], () => void load())
</script>

<template>
  <section class="page">
    <div class="page-heading">
      <div>
        <h1>{{ $t('discussion.title') }}</h1>
      </div>
      <RouterLink
        v-if="canCreateThread"
        class="primary"
        :to="{
          path: workspacePath('/discussions/new'),
          query: problemSlug ? { problem: problemSlug } : {},
        }"
      >
        {{ $t('discussion.newThread') }}
      </RouterLink>
    </div>

    <!-- 发新帖 -->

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
              :placeholder="$t('discussion.searchPlaceholder')"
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
                <option value="floorCount">
                  {{ $t('discussion.sortFloorCount') }}
                </option>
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

      <template v-if="isLoading && items.length === 0" />
      <div
        v-else-if="!isLoading && items.length === 0 && !errorMessage"
        class="card status-card"
      >
        {{ $t('common.empty') }}
      </div>

      <div v-else class="card discussion-list">
        <RouterLink
          v-for="item in items"
          :key="item.id"
          class="discussion-row"
          :to="workspacePath(`/discussions/${item.id}`)"
        >
          <span class="discussion-title">
            <span
              v-if="item.isPinned"
              class="discussion-badge discussion-badge--pin"
              :title="$t('discussion.pinned')"
              >📌</span
            >
            <span
              v-if="item.isLocked"
              class="discussion-badge"
              :title="$t('discussion.locked')"
              >🔒</span
            >
            <span
              v-if="item.moderationState !== 'published'"
              class="discussion-badge discussion-badge--muted"
              >{{ $t(`moderation.${item.moderationState}`) }}</span
            >
            {{ item.title }}
          </span>
          <span class="muted discussion-meta">
            <span class="discussion-meta-author">
              <UserIdentity
                :user-id="item.authorId"
                :display-name="item.authorDisplayName ?? item.authorId.slice(0, 8)"
                :role="item.authorRole ?? 'user'"
                :tags="item.authorTags ?? []"
                :link="false"
                compact
              />
            </span>
            · {{ formatTime(item.createdAt) }} ·
            {{ $t('discussion.floorCount', { n: item.floorCount }) }}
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
</style>
