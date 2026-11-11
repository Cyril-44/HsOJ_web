<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { useDebouncedSearch } from '../shared/composables/useDebouncedSearch'
import SearchPanel from '../shared/components/SearchPanel.vue'
import DirectoryPanel from '../shared/components/DirectoryPanel.vue'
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
const query = ref('')
const settledQuery = ref('')
const view = ref<'list' | 'grid'>(
  localStorage.getItem('favorites-view') === 'grid' ? 'grid' : 'list',
)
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
      ...(settledQuery.value ? { q: settledQuery.value } : {}),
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
const searchDebounce = useDebouncedSearch(query, 300, () => {
  settledQuery.value = query.value.trim()
  if (page.value !== 1) page.value = 1
  else void load()
})
function searchNow() {
  searchDebounce.cancel()
  settledQuery.value = query.value.trim()
  if (page.value !== 1) page.value = 1
  else void load()
}
function setView(next: 'list' | 'grid') {
  view.value = next
  localStorage.setItem('favorites-view', next)
}
const categoryIconPaths: Record<FavoriteCategory, string> = {
  problem: 'M4 4h16v16H4z M8 8h8 M8 12h8 M8 16h5',
  blog: 'M5 3h14v18H5z M8 7h8 M8 11h8 M8 15h6',
  discussion: 'M4 5h16v12H9l-5 4z M8 9h8 M8 13h5',
  contest:
    'M8 4h8v5a4 4 0 0 1-8 0z M12 13v5 M8 21h8 M8 6H4v2a4 4 0 0 0 4 4 M16 6h4v2a4 4 0 0 1-4 4',
  team: 'M16 20v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 10a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M22 20v-2a4 4 0 0 0-3-3.87 M16 2.13a4 4 0 0 1 0 7.75',
  user: 'M20 21v-2a7 7 0 0 0-14 0v2 M13 10a4 4 0 1 0 0-8 4 4 0 0 0 0 8',
  submission:
    'M8 5h12 M8 12h12 M8 19h12 M3 5l1 1 2-2 M3 12l1 1 2-2 M3 19l1 1 2-2',
  other: 'M6 3h12v18l-6-4-6 4z',
}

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
      <h1 class="sr-only">{{ $t('favorites.title') }}</h1>
      <div>
        <p>{{ $t('favorites.count', { count: total }) }}</p>
      </div>
    </header>
    <DirectoryPanel>
      <template #filters>
        <SearchPanel embedded class="favorite-search" @submit="searchNow">
          <template #above>
            <label class="category-filter">
              <span>{{ $t('favorites.category') }}</span>
              <select v-model="category">
                <option value="">{{ $t('favorites.allCategories') }}</option>
                <option v-for="item in categories" :key="item" :value="item">
                  {{ $t(`favorites.categories.${item}`) }}
                </option>
              </select>
            </label>
            <div
              class="view-switch"
              role="group"
              :aria-label="$t('favorites.view')"
            >
              <button
                type="button"
                :aria-label="$t('favorites.listView')"
                :aria-pressed="view === 'list'"
                @click="setView('list')"
              >
                ☷
              </button>
              <button
                type="button"
                :aria-label="$t('favorites.gridView')"
                :aria-pressed="view === 'grid'"
                @click="setView('grid')"
              >
                ▦
              </button>
            </div>
          </template>
          <template #search>
            <input
              v-model="query"
              type="search"
              :aria-label="$t('favorites.search')"
              :placeholder="$t('favorites.searchPlaceholder')"
            />
            <button class="primary" type="submit">
              {{ $t('common.search') }}
            </button>
          </template>
        </SearchPanel>
      </template>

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
        <div v-else-if="view === 'list'" class="favorites-table-wrap">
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
        <div v-else class="favorite-grid">
          <div class="favorite-grid-tools">
            <label
              ><span>{{ $t('favorites.sort') }}</span
              ><select
                :value="sort"
                @change="
                  setSort(
                    ($event.target as HTMLSelectElement).value as
                      'title' | 'time',
                  )
                "
              >
                <option value="time">{{ $t('favorites.savedAt') }}</option>
                <option value="title">{{ $t('favorites.name') }}</option>
              </select></label
            >
            <button
              type="button"
              :aria-label="$t('favorites.order')"
              @click="order = order === 'asc' ? 'desc' : 'asc'"
            >
              {{ order === 'asc' ? '↑' : '↓' }}
            </button>
          </div>
          <article v-for="item in items" :key="item.path" class="favorite-tile">
            <svg
              class="category-icon"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.7"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path :d="categoryIconPaths[item.category]" />
            </svg>
            <RouterLink v-if="isSafeFavoritePath(item.path)" :to="item.path">{{
              item.title || item.path
            }}</RouterLink
            ><span v-else>{{ item.title || item.path }}</span>
            <button
              class="remove-favorite"
              type="button"
              :aria-label="$t('favorites.removeNamed', { title: item.title })"
              @click="remove(item)"
            >
              ×
            </button>
          </article>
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
    </DirectoryPanel>
  </main>
</template>

<style scoped>
.favorites-page {
  width: 100%;
  min-width: 0;
  padding: 24px;
}
.favorite-search {
  width: 100%;
}
.view-switch {
  display: flex;
  gap: 4px;
}
.view-switch button {
  border: 1px solid var(--border);
  border-radius: 7px;
  background: var(--surface);
  color: var(--text);
  padding: 6px 10px;
  cursor: pointer;
}
.view-switch button[aria-pressed='true'] {
  color: var(--primary);
  border-color: var(--primary);
}
.favorite-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 220px), 1fr));
  gap: 12px;
  padding: 14px;
}
.favorite-grid-tools {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  grid-column: 1 / -1;
}
.favorite-grid-tools label {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--muted);
  font-size: 0.85rem;
  white-space: nowrap;
}
.favorite-grid-tools select,
.favorite-grid-tools button {
  min-height: 32px;
  padding: 5px 8px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--surface);
  color: var(--text);
}
.favorite-tile {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 10px;
  min-width: 0;
  min-height: 150px;
  padding: 18px;
  border: 1px solid var(--border);
  border-radius: 9px;
}
.favorite-tile a,
.favorite-tile > span:not(.category-icon) {
  max-width: calc(100% - 32px);
  min-width: 0;
  overflow: hidden;
  color: var(--primary);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.category-icon {
  width: 34px;
  height: 34px;
  flex: none;
  color: var(--primary);
}
.favorites-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 16px;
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
  flex-shrink: 0;
  white-space: nowrap;
}
.category-filter select {
  min-width: 145px;
  padding: 7px 9px;
  border: 1px solid var(--border);
  border-radius: 8px;
  color: var(--text);
  background: var(--surface);
}
.favorites-card { min-width: 0; }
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
.favorite-tile .remove-favorite {
  position: absolute;
  top: 10px;
  right: 10px;
  margin: 0;
  opacity: 1;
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
  flex-shrink: 0;
  padding: 5px 9px;
  border: 1px solid var(--border);
  border-radius: 7px;
  background: var(--surface);
  cursor: pointer;
  white-space: nowrap;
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
    flex-wrap: wrap;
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
  .favorite-grid {
    grid-template-columns: minmax(0, 1fr);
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
