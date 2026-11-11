<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { useI18n } from 'vue-i18n'
import {
  favoritesApi,
  isSafeFavoritePath,
  type FavoriteCategory,
  type FavoriteItem,
} from '../features/favorites/api'

const { t, locale } = useI18n()
const categories: FavoriteCategory[] = [
  'problem',
  'blog',
  'discussion',
  'contest',
  'team',
  'user',
  'submission',
  'other',
]
const category = ref<FavoriteCategory | ''>('')
const sort = ref<'title' | 'time'>('time')
const order = ref<'asc' | 'desc'>('desc')
const page = ref(1)
const pageSize = 20
const items = ref<FavoriteItem[]>([])
const total = ref(0)
const loading = ref(true)
const error = ref('')
let generation = 0
const pageCount = computed(() => Math.max(1, Math.ceil(total.value / pageSize)))

async function load() {
  const current = ++generation
  loading.value = true
  error.value = ''
  try {
    const result = await favoritesApi.list({
      ...(category.value ? { category: category.value } : {}),
      sort: sort.value,
      order: order.value,
      page: page.value,
      pageSize,
    })
    if (generation !== current) return
    items.value = result.items
    total.value = result.total
    if (result.page !== page.value) page.value = result.page
  } catch {
    if (generation === current) error.value = t('favorites.listFailed')
  } finally {
    if (generation === current) loading.value = false
  }
}
watch([category, sort, order], () => {
  if (page.value !== 1) page.value = 1
  else void load()
})
watch(page, () => void load())
onMounted(() => void load())

function setSort(field: 'title' | 'time') {
  if (sort.value === field) order.value = order.value === 'asc' ? 'desc' : 'asc'
  else {
    sort.value = field
    order.value = field === 'title' ? 'asc' : 'desc'
  }
  page.value = 1
}
function ariaSort(field: 'title' | 'time') {
  return sort.value !== field
    ? 'none'
    : order.value === 'asc'
      ? 'ascending'
      : 'descending'
}
function formatDate(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat(locale.value, {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(date)
}
async function remove(item: FavoriteItem) {
  try {
    await favoritesApi.save({
      path: item.path,
      title: item.title,
      category: item.category,
      saved: false,
    })
    if (items.value.length === 1 && page.value > 1) page.value -= 1
    else void load()
  } catch {
    error.value = t('favorites.removeFailed')
  }
}
</script>

<template>
  <main class="favorites-page">
    <header class="favorites-heading">
      <div>
        <h1>{{ $t('favorites.title') }}</h1>
        <p>{{ $t('favorites.count', { count: total }) }}</p>
      </div>
      <label class="category-filter">
        <span>{{ $t('favorites.category') }}</span>
        <select v-model="category">
          <option value="">{{ $t('favorites.allCategories') }}</option>
          <option v-for="item in categories" :key="item" :value="item">
            {{ $t(`favorites.categories.${item}`) }}
          </option>
        </select>
      </label>
    </header>

    <section class="favorites-card" :aria-busy="loading">
      <p v-if="error" class="favorites-error" role="alert">
        {{ error }}
        <button type="button" @click="load">{{ $t('common.retry') }}</button>
      </p>
      <p v-if="loading" class="favorites-state" role="status">
        {{ $t('favorites.loading') }}
      </p>
      <p v-else-if="!items.length" class="favorites-state">
        {{ $t('favorites.empty') }}
      </p>
      <div v-else class="favorites-table-wrap">
        <table class="favorites-table">
          <thead>
            <tr>
              <th scope="col" :aria-sort="ariaSort('title')">
                <button type="button" @click="setSort('title')">
                  {{ $t('favorites.name')
                  }}<span aria-hidden="true">{{
                    sort === 'title' ? (order === 'asc' ? ' ↑' : ' ↓') : ''
                  }}</span>
                </button>
              </th>
              <th scope="col" :aria-sort="ariaSort('time')">
                <button type="button" @click="setSort('time')">
                  {{ $t('favorites.savedAt')
                  }}<span aria-hidden="true">{{
                    sort === 'time' ? (order === 'asc' ? ' ↑' : ' ↓') : ''
                  }}</span>
                </button>
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="item in items" :key="item.path">
              <td>
                <div class="favorite-title-cell">
                  <RouterLink
                    v-if="isSafeFavoritePath(item.path)"
                    :to="item.path"
                    >{{ item.title || item.path }}</RouterLink
                  ><span v-else>{{ item.title || item.path }}</span
                  ><button
                    class="remove-favorite"
                    type="button"
                    :aria-label="
                      $t('favorites.removeNamed', { title: item.title })
                    "
                    :title="$t('favorites.remove')"
                    @click="remove(item)"
                  >
                    ×
                  </button>
                </div>
              </td>
              <td class="favorite-date">{{ formatDate(item.savedAt) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <footer v-if="!loading && total" class="favorites-pagination">
        <span>{{
          $t('favorites.pageSummary', { page, pages: pageCount, total })
        }}</span>
        <div>
          <button type="button" :disabled="page <= 1" @click="page -= 1">
            {{ $t('pagination.prev') }}</button
          ><button
            type="button"
            :disabled="page >= pageCount"
            @click="page += 1"
          >
            {{ $t('pagination.next') }}
          </button>
        </div>
      </footer>
    </section>
  </main>
</template>

<style scoped>
.favorites-page {
  max-width: 980px;
  margin: 0 auto;
  padding: 24px;
}
.favorites-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 16px;
}
.favorites-heading h1 {
  margin: 0;
  font-size: 1.35rem;
}
.favorites-heading p {
  margin: 5px 0 0;
  color: var(--muted);
  font-size: 0.88rem;
}
.category-filter {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--muted);
  font-size: 0.9rem;
}
.category-filter select {
  min-width: 145px;
  padding: 7px 9px;
  border: 1px solid var(--border);
  border-radius: 8px;
  color: var(--text);
  background: var(--surface);
}
.favorites-card {
  overflow: hidden;
  border: 1px solid var(--border);
  border-radius: 12px;
  background: var(--surface);
}
.favorites-table {
  width: 100%;
  border-collapse: collapse;
}
.favorites-table th,
.favorites-table td {
  padding: 11px 16px;
  border-bottom: 1px solid var(--border);
  text-align: left;
}
.favorites-table th {
  color: var(--muted);
  font-size: 0.8rem;
  font-weight: 600;
}
.favorites-table th:first-child {
  width: 70%;
}
.favorites-table th button {
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.favorites-table th button:focus-visible,
.favorites-pagination button:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: 2px;
}
.favorite-title-cell {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.favorite-title-cell a {
  overflow: hidden;
  color: var(--primary);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.favorite-title-cell a:hover {
  text-decoration: underline;
}
.remove-favorite {
  flex: none;
  margin-left: auto;
  padding: 1px 7px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--muted);
  opacity: 0;
  cursor: pointer;
}
tr:hover .remove-favorite,
tr:focus-within .remove-favorite,
.remove-favorite:focus-visible {
  opacity: 1;
}
.remove-favorite:hover {
  color: var(--danger, #c33);
  background: color-mix(in srgb, var(--danger, #c33) 10%, transparent);
}
.favorite-date {
  color: var(--muted);
  white-space: nowrap;
  font-size: 0.88rem;
}
.favorites-state {
  padding: 36px 16px;
  color: var(--muted);
  text-align: center;
}
.favorites-error {
  margin: 0;
  padding: 10px 16px;
  color: var(--danger, #c33);
  background: color-mix(in srgb, var(--danger, #c33) 8%, transparent);
}
.favorites-error button {
  border: 0;
  background: none;
  color: inherit;
  text-decoration: underline;
  cursor: pointer;
}
.favorites-pagination {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 14px;
  color: var(--muted);
  font-size: 0.85rem;
}
.favorites-pagination div {
  display: flex;
  gap: 6px;
}
.favorites-pagination button {
  padding: 5px 9px;
  border: 1px solid var(--border);
  border-radius: 7px;
  background: var(--surface);
  cursor: pointer;
}
.favorites-pagination button:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
@media (max-width: 600px) {
  .favorites-page {
    padding: 16px 12px;
  }
  .favorites-heading {
    align-items: flex-start;
  }
  .favorites-heading h1 {
    font-size: 1.2rem;
  }
  .category-filter {
    align-items: flex-start;
    flex-direction: column;
    gap: 4px;
  }
  .category-filter select {
    min-width: 120px;
    max-width: 145px;
  }
  .favorites-table th,
  .favorites-table td {
    padding: 10px 9px;
  }
  .favorites-table th:first-child {
    width: 58%;
  }
  .favorite-date {
    white-space: normal;
    font-size: 0.8rem;
  }
  .remove-favorite {
    opacity: 1;
  }
}
</style>
