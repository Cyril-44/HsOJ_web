<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  adminTrashApi,
  type TrashEntry,
  type TrashType,
} from '../features/admin/trash-api'
import { useAuthStore } from '../features/auth/stores/auth'
import { ADMIN_CAPABILITIES, hasAdminCapability } from '../features/admin/capabilities'
import { getApiErrorMessage } from '../shared/api/http'
import { useNotificationMessage } from '../shared/notifications/notifications'
import PaginationBar from '../shared/components/PaginationBar.vue'
import SearchPanel from '../shared/components/SearchPanel.vue'
import ReasonAction from '../shared/components/ReasonAction.vue'
import UserIdentity from '../shared/components/UserIdentity.vue'

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
function isUuid(value?: string) {
  return Boolean(value && uuidPattern.test(value))
}

const { t } = useI18n()
const auth = useAuthStore()
const isAdmin = computed(() => hasAdminCapability(auth.user, ADMIN_CAPABILITIES.trash))
const types: TrashType[] = [
  'problems',
  'contests',
  'discussions',
  'blogs',
  'pastes',
]
const activeType = ref<TrashType>('problems')
const keyword = ref('')
const items = ref<TrashEntry[]>([])
const page = ref(1)
const pageSize = ref(20)
const total = ref(0)
const loading = ref(false)
const restoringId = ref('')
const errorMessage = useNotificationMessage('error')
const successMessage = useNotificationMessage('success')
const pageCount = computed(() =>
  Math.max(1, Math.ceil(total.value / pageSize.value)),
)
let requestId = 0
let debounceTimer = 0

function formatDateTime(value: string): string {
  return value ? new Date(value).toLocaleString() : '—'
}

async function load(targetPage = page.value) {
  const request = ++requestId
  const type = activeType.value
  page.value = targetPage
  loading.value = true
  errorMessage.value = ''
  try {
    const result = await adminTrashApi.list({
      type,
      q: keyword.value.trim() || undefined,
      page: targetPage,
      pageSize: pageSize.value,
    })
    if (request !== requestId || type !== activeType.value) return
    items.value = result.items
    total.value = result.total
    page.value = result.page
    pageSize.value = result.pageSize
  } catch (cause) {
    if (request === requestId && type === activeType.value)
      errorMessage.value = getApiErrorMessage(cause)
  } finally {
    if (request === requestId) loading.value = false
  }
}

function selectType(type: TrashType) {
  if (activeType.value === type) return
  activeType.value = type
  page.value = 1
  void load(1)
}

function submitSearch() {
  window.clearTimeout(debounceTimer)
  void load(1)
}

function changePage(target: number) {
  void load(target)
}

async function restore(item: TrashEntry, reason: string) {
  if (restoringId.value) return
  if (item.type === 'pastes' && item.version === undefined) {
    errorMessage.value = t('trash.versionMissing')
    return
  }
  restoringId.value = item.id
  errorMessage.value = ''
  try {
    await adminTrashApi.restore(item.type, item.id, {
      reason,
      ...(item.type === 'pastes' ? { expectedVersion: item.version } : {}),
    })
    successMessage.value = t('trash.restoredItem', {
      title: item.title || item.id,
    })
    await load(page.value)
  } catch (cause) {
    errorMessage.value = getApiErrorMessage(cause)
  } finally {
    restoringId.value = ''
  }
}

watch(keyword, () => {
  window.clearTimeout(debounceTimer)
  debounceTimer = window.setTimeout(() => void load(1), 300)
}, { flush: 'sync' })
onMounted(() => {
  if (isAdmin.value) void load(1)
})
onBeforeUnmount(() => {
  requestId++
  window.clearTimeout(debounceTimer)
})
</script>

<template>
  <section class="page">
    <div class="page-heading admin-toolbar">
      <button
        v-if="isAdmin"
        class="secondary"
        type="button"
        :disabled="loading"
        @click="load(page)"
      >
        {{ $t('common.retry') }}
      </button>
    </div>

    <div v-if="!isAdmin" class="card status-card" role="alert">
      {{ $t('trash.adminOnly') }}
    </div>
    <template v-else>
      <nav
        class="trash-tabs"
        :aria-label="$t('trash.types.label')"
        role="tablist"
      >
        <button
          v-for="type in types"
          :key="type"
          type="button"
          role="tab"
          :aria-selected="activeType === type"
          :class="{ active: activeType === type }"
          @click="selectType(type)"
        >
          {{ $t(`trash.types.${type}`) }}
        </button>
      </nav>

      <SearchPanel @submit="submitSearch">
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

      <div v-if="errorMessage" class="card status-card" role="alert">
        {{ errorMessage }}
        <button class="primary" type="button" @click="load(page)">
          {{ $t('common.retry') }}
        </button>
      </div>
      <template v-else-if="loading && items.length === 0" />
      <div v-else-if="!loading && items.length === 0" class="card status-card">
        {{ $t('trash.empty') }}
      </div>
      <template v-else>
        <div class="card data-table">
          <div class="data-row data-head trash-grid">
            <span>{{ $t('trash.item') }}</span>
            <span>{{ $t('trash.deletedAt') }}</span>
            <span>{{ $t('trash.deletedBy') }}</span>
            <span>{{ $t('problemEditor.reason') }}</span>
            <span>{{ $t('common.actions') }}</span>
          </div>
          <div
            v-for="item in items"
            :key="`${item.type}:${item.id}`"
            class="data-row trash-grid"
          >
            <span class="trash-item">
              <strong>{{ item.title || item.id }}</strong>
              <small class="mono">{{ item.id }}</small>
            </span>
            <span>{{ formatDateTime(item.deletedAt) }}</span>
            <span>
              <UserIdentity
                v-if="item.deletedBy && isUuid(item.deletedBy)"
                :user-id="item.deletedBy"
                compact
              />
              <UserIdentity
                v-else-if="item.deletedBy"
                :display-name="item.deletedBy"
                :link="false"
                compact
              />
              <template v-else>—</template>
            </span>
            <span class="table-note">{{ item.reason || '—' }}</span>
            <span class="table-actions">
              <ReasonAction
                :action-label="$t('trash.restore')"
                :auto-reason="
                  $t('trash.restoreReason', { title: item.title || item.id })
                "
                button-class="secondary"
                :disabled="Boolean(restoringId)"
                @run="restore(item, $event)"
              />
            </span>
          </div>
        </div>
        <PaginationBar
          :page="page"
          :pages="pageCount"
          :total="total"
          @update:page="changePage"
        />
      </template>
    </template>
  </section>
</template>

<style scoped>
.trash-tabs {
  display: flex;
  gap: 6px;
  margin: 8px 0 12px;
  overflow-x: auto;
  border-bottom: 1px solid var(--border);
}
.trash-tabs button {
  flex: 0 0 auto;
  padding: 8px 12px;
  border: 0;
  border-bottom: 2px solid transparent;
  border-radius: 0;
  background: transparent;
  color: var(--muted);
  font-weight: 700;
}
.trash-tabs button.active {
  border-bottom-color: var(--primary);
  color: var(--primary);
}
.trash-grid {
  grid-template-columns: minmax(160px, 1.3fr) minmax(150px, 1fr) minmax(
      120px,
      0.8fr
    ) minmax(160px, 1.5fr) 100px;
}
.trash-item {
  display: grid;
  gap: 3px;
  min-width: 0;
}
.trash-item small {
  overflow: hidden;
  color: var(--muted);
  text-overflow: ellipsis;
}
@media (max-width: 760px) {
  .trash-grid {
    grid-template-columns: minmax(130px, 1fr) minmax(135px, 1fr) 92px;
  }
  .trash-grid > :nth-child(3),
  .trash-grid > :nth-child(4) {
    grid-column: 1 / -1;
    display: block;
    font-size: 0.84rem;
  }
}
</style>
