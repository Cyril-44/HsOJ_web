<script setup lang="ts">
import { useNotificationMessage } from '../shared/notifications/notifications'
import { useI18n } from 'vue-i18n'
import { onMounted, ref } from 'vue'
import { problemApi } from '../features/problem/api'
import type { DeletedProblemSummary } from '../features/problem/types'
import { getApiErrorMessage } from '../shared/api/http'
import { useServerPagination } from '../shared/composables/useServerPagination'
import { useDebouncedSearch } from '../shared/composables/useDebouncedSearch'
import PaginationBar from '../shared/components/PaginationBar.vue'
import SearchPanel from '../shared/components/SearchPanel.vue'
import AdminTabs from '../features/admin/components/AdminTabs.vue'

const { t } = useI18n()

/** 题目回收站：管理员服务端搜索和分页，恢复会创建新的历史版本。 */
const errorMessage = useNotificationMessage('error')
const actionMessage = useNotificationMessage('success')
const restoringSlug = ref(''),
  keyword = ref('')
const {
  items,
  isLoading,
  page,
  pageCount,
  total,
  go,
  load: loadPage,
} = useServerPagination<DeletedProblemSummary>({
  kind: 'problems',
  fetchPage: (page, pageSize) =>
    problemApi
      .trash({ q: keyword.value.trim() || undefined, page, pageSize })
      .then((result) => {
        errorMessage.value = ''
        return result
      })
      .catch((cause) => {
        errorMessage.value = getApiErrorMessage(cause)
        throw cause
      }),
})
const searchDebounce = useDebouncedSearch(keyword, 300, () => void loadPage(1))

function formatDateTime(iso?: string): string {
  return iso ? new Date(iso).toLocaleString() : '—'
}

function load() {
  searchDebounce.cancel()
  errorMessage.value = ''
  return loadPage(1)
}

function goToPage(target: number) {
  searchDebounce.cancel()
  go(target)
}

async function restore(item: DeletedProblemSummary) {
  restoringSlug.value = item.slug
  errorMessage.value = ''
  try {
    await problemApi.restore(item.slug, {
      reason: 'Restored from the problem recycle bin',
    })
    await loadPage(page.value)
    actionMessage.value = t('trash.restored', { slug: item.slug })
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    restoringSlug.value = ''
  }
}

onMounted(load)
</script>

<template>
  <section class="page">
    <div class="page-heading">
      <div>
        <p class="eyebrow">
          {{ $t('nav.admin') }}
        </p>
        <h1>{{ $t('trash.title') }}</h1>
      </div>
      <button class="secondary" type="button" @click="load">
        {{ $t('common.retry') }}
      </button>
    </div>

    <AdminTabs />

    <p class="muted trash-hint">
      {{ $t('trash.hint') }}
    </p>

    <SearchPanel @submit="load">
      <template #search>
        <input
          v-model="keyword"
          type="search"
          :placeholder="$t('trash.searchPlaceholder')"
          :aria-label="$t('common.search')"
        />
        <button type="submit" class="primary">
          {{ $t('common.search') }}
        </button>
      </template>
    </SearchPanel>

    <div v-if="isLoading" class="card status-card">
      {{ $t('common.loading') }}
    </div>
    <div v-else-if="errorMessage" class="card status-card">
      {{ errorMessage }}
      <button class="primary" type="button" @click="load">
        {{ $t('common.retry') }}
      </button>
    </div>
    <div v-else-if="items.length === 0" class="card status-card">
      {{ $t('trash.empty') }}
    </div>
    <template v-else>
      <div class="card data-table">
        <div class="data-row data-head trash-grid">
          <span>{{ $t('problem.slug') }}</span>
          <span>{{ $t('problem.name') }}</span>
          <span>{{ $t('trash.deletedAt') }}</span>
          <span>{{ $t('problemEditor.reason') }}</span>
          <span>{{ $t('common.actions') }}</span>
        </div>
        <div v-for="item in items" :key="item.slug" class="data-row trash-grid">
          <span class="mono">{{ item.slug }}</span>
          <span>{{ item.title || '—' }}</span>
          <span>{{ formatDateTime(item.deletedAt) }}</span>
          <span class="table-note">
            {{ item.reason || '—' }}
          </span>
          <span class="table-actions">
            <button
              class="secondary"
              type="button"
              :disabled="restoringSlug === item.slug"
              @click="restore(item)"
            >
              {{ $t('trash.restore') }}
            </button>
          </span>
        </div>
      </div>
      <PaginationBar
        :page="page"
        :pages="pageCount"
        :total="total"
        @update:page="goToPage"
      />
    </template>
  </section>
</template>

<style scoped>
.trash-hint {
  margin: 0;
  font-size: 0.84rem;
}
.trash-grid {
  grid-template-columns:
    minmax(140px, 1fr) minmax(180px, 2fr) minmax(160px, 1fr)
    minmax(160px, 1.4fr) 110px;
}
</style>
