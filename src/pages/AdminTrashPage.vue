<script setup lang="ts">
import { useNotificationMessage } from '../shared/notifications/notifications'
import { useI18n } from 'vue-i18n'
import { computed, onMounted, ref } from 'vue'
import { problemApi } from '../features/problem/api'
import type { DeletedProblemSummary } from '../features/problem/types'
import { getApiErrorMessage } from '../shared/api/http'
import { PAGE_SIZES } from '../shared/pagination'
import { usePagination } from '../shared/composables/usePagination'
import PaginationBar from '../shared/components/PaginationBar.vue'
import AdminTabs from '../features/admin/components/AdminTabs.vue'

const { t } = useI18n()

/**
 * 题目回收站（管理员）：列出全部已删除（retracted）题目，
 * 支持题号/标题搜索与分页；行内「恢复」直接还原为 active 修订。
 * 删除永不销毁数据——不可变修订历史完整保留，回收站只增不减。
 * GET /admin/problems/trash 为 designed 契约，未上线时显示可重试错误。
 */
const items = ref<DeletedProblemSummary[]>([])
const isLoading = ref(true)
const errorMessage = useNotificationMessage('error')
const actionMessage = useNotificationMessage('success')
const restoringSlug = ref('')
const keyword = ref('')

const filtered = computed(() => {
  const text = keyword.value.trim().toLowerCase()
  if (!text) return items.value
  return items.value.filter(
    (item) =>
      item.slug.toLowerCase().includes(text) ||
      (item.title ?? '').toLowerCase().includes(text),
  )
})

const { page, pageCount, paged } = usePagination(filtered, PAGE_SIZES.problems)

function formatDateTime(iso?: string): string {
  return iso ? new Date(iso).toLocaleString() : '—'
}

async function load() {
  isLoading.value = true
  errorMessage.value = ''
  try {
    items.value = (await problemApi.trash()).items
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    isLoading.value = false
  }
}

async function restore(item: DeletedProblemSummary) {
  restoringSlug.value = item.slug
  errorMessage.value = ''
  try {
    await problemApi.restore(item.slug, {
      reason: 'Restored from the problem recycle bin',
    })
    items.value = items.value.filter((entry) => entry.slug !== item.slug)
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
      <button
        class="secondary"
        type="button"
        @click="load"
      >
        {{ $t('common.retry') }}
      </button>
    </div>

    <AdminTabs />

    <p class="muted trash-hint">
      {{ $t('trash.hint') }}
    </p>

    <form
      class="filter-bar card"
      @submit.prevent
    >
      <label>
        {{ $t('common.search') }}
        <input
          v-model="keyword"
          type="search"
          :placeholder="$t('trash.searchPlaceholder')"
        >
      </label>
    </form>

    <div
      v-if="isLoading"
      class="card status-card"
    >
      {{ $t('common.loading') }}
    </div>
    <div
      v-else-if="errorMessage"
      class="card status-card"
    >
      {{ errorMessage }}
      <button
        class="primary"
        type="button"
        @click="load"
      >
        {{ $t('common.retry') }}
      </button>
    </div>
    <div
      v-else-if="filtered.length === 0"
      class="card status-card"
    >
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
        <div
          v-for="item in paged"
          :key="item.slug"
          class="data-row trash-grid"
        >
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
        v-model:page="page"
        :pages="pageCount"
        :total="filtered.length"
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
  grid-template-columns: minmax(140px, 1fr) minmax(180px, 2fr) minmax(160px, 1fr) minmax(160px, 1.4fr) 110px;
}
</style>
