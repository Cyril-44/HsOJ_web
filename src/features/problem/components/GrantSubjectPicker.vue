<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { authApi } from '../../auth/api'
import { siteAdminApi } from '../../admin/api'
import { teamApi } from '../../team/api'
import { useAuthStore } from '../../auth/stores/auth'
import { useDebouncedSearch } from '../../../shared/composables/useDebouncedSearch'
import { getApiErrorMessage } from '../../../shared/api/http'
import PaginationBar from '../../../shared/components/PaginationBar.vue'

export type GrantSubjectOption = { id: string; label: string }
const props = defineProps<{
  kind: 'user' | 'team'
  single?: boolean
  excludeId?: string
  activeOnly?: boolean
}>()
const model = defineModel<GrantSubjectOption[]>({ required: true })
const emit = defineEmits<{ resolved: [items: GrantSubjectOption[]] }>()
const { t } = useI18n()
const auth = useAuthStore()
const root = ref<HTMLElement | null>(null)
const resultsId = useId()
const query = ref('')
const open = ref(false)
const items = ref<GrantSubjectOption[]>([])
const loading = ref(false)
const error = ref('')
const page = ref(1)
const total = ref(0)
const pageSize = 10
const pages = computed(() => Math.max(1, Math.ceil(total.value / pageSize)))
const selected = computed(() => new Set(model.value.map((item) => item.id)))
const searchLabel = computed(() =>
  t(
    props.kind === 'user'
      ? 'problemAccess.searchPeople'
      : 'problemAccess.searchTeams',
  ),
)
let generation = 0
let loaded = false

async function load(target = 1) {
  const run = ++generation
  loading.value = true
  error.value = ''
  try {
    const params = {
      q: query.value.trim() || undefined,
      page: target,
      pageSize,
    }
    let result: { items: GrantSubjectOption[]; total: number }
    if (props.kind === 'team') {
      const response = await teamApi.list(params)
      result = {
        items: response.items.map((item) => ({
          id: item.id,
          label: item.name,
        })),
        total: response.total,
      }
    } else {
      const response = await (auth.user?.role === 'admin'
        ? siteAdminApi.users({ ...params, active: props.activeOnly || undefined })
        : authApi.listUsers(params))
      result = {
        items: response.items.map((item) => ({
          id: item.id,
          label: item.displayName,
        })),
        total: response.total,
      }
    }
    if (run !== generation) return
    items.value = result.items
    total.value = result.total
    page.value = target
    loaded = true
    emit('resolved', result.items)
  } catch (e) {
    if (run === generation) error.value = getApiErrorMessage(e)
  } finally {
    if (run === generation) loading.value = false
  }
}
watch(
  query,
  () => {
    generation++
    loading.value = true
  },
  { flush: 'sync' },
)
useDebouncedSearch(query, 300, () => {
  if (open.value) void load()
})
watch(
  () => props.kind,
  () => {
    generation++
    query.value = ''
    items.value = []
    error.value = ''
    page.value = 1
    total.value = 0
    loaded = false
    if (open.value) void load()
  },
)
function show() {
  open.value = true
  if (!loaded || loading.value) void load()
}
function toggle(item: GrantSubjectOption) {
  if (item.id === props.excludeId) return
  if (selected.value.has(item.id)) {
    model.value = model.value.filter((entry) => entry.id !== item.id)
  } else if (props.single) {
    model.value = [item]
    open.value = false
  } else {
    model.value = [...model.value, item]
  }
}
function outside(event: MouseEvent) {
  // A page click can replace its own loading/result DOM before bubbling here.
  if (root.value && !event.composedPath().includes(root.value))
    open.value = false
}
// Close after the target's click; collapsing on mousedown moves the form
// before mouseup and can swallow checkbox/button clicks below the results.
onMounted(() => document.addEventListener('click', outside))
onBeforeUnmount(() => {
  generation++
  document.removeEventListener('click', outside)
})
</script>

<template>
  <div
    ref="root"
    class="subject-picker"
    @keydown.esc.stop.prevent="open = false"
  >
    <div class="subject-search">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="10.5" cy="10.5" r="6.5" />
        <path d="m16 16 4 4" />
      </svg>
      <input
        v-model="query"
        type="search"
        :aria-label="searchLabel"
        :placeholder="searchLabel"
        :aria-expanded="open"
        :aria-controls="resultsId"
        @focus="show"
        @keydown.enter.prevent
      />
    </div>
    <div v-if="model.length" class="subject-chips">
      <button
        v-for="item in model"
        :key="item.id"
        type="button"
        :aria-label="t('problemAccess.unselect', { name: item.label })"
        @click="toggle(item)"
      >
        {{ item.label }}
        <span v-if="single" class="mono">{{ item.id.slice(0, 8) }}</span>
        <span aria-hidden="true">×</span>
      </button>
    </div>
    <div
      v-if="open"
      :id="resultsId"
      class="subject-results"
      :aria-busy="loading"
    >
      <p v-if="error" role="alert">
        {{ error }}
        <button type="button" class="small-button" @click="load(page)">
          {{ t('common.retry') }}
        </button>
      </p>
      <template v-else-if="loading" />
      <template v-else>
        <div class="subject-options">
          <label
            v-for="item in items"
            :key="item.id"
            class="subject-option"
            :class="{ selected: selected.has(item.id) }"
          >
            <input
              :type="single ? 'radio' : 'checkbox'"
              :disabled="item.id === excludeId"
              :checked="selected.has(item.id)"
              @change="toggle(item)"
            />
            <span class="subject-avatar" aria-hidden="true">{{
              item.label.slice(0, 1)
            }}</span>
            <span class="subject-name">{{ item.label }}</span>
            <span class="mono muted">{{ item.id.slice(0, 8) }}</span>
          </label>
          <p v-if="!items.length" class="muted">
            {{ t('problemAccess.noMatches') }}
          </p>
        </div>
        <PaginationBar
          :page="page"
          :pages="pages"
          :total="total"
          @update:page="load"
        />
      </template>
    </div>
  </div>
</template>

<style scoped>
.subject-picker {
  display: grid;
  gap: 8px;
  min-width: 0;
}
.subject-search {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 10px;
  border: 1px solid var(--border);
  border-radius: 4px;
  background: var(--surface-raised);
}
.subject-search:focus-within {
  border-color: var(--primary);
  box-shadow: 0 0 0 2px var(--primary-soft);
}
.subject-search svg {
  flex: none;
  width: 16px;
  height: 16px;
  stroke: var(--muted);
  fill: none;
  stroke-width: 1.8;
}
.subject-search input {
  width: 100%;
  min-width: 0;
  height: 34px;
  padding: 6px 0;
  border: 0;
  outline: none;
  background: transparent;
  font-size: 13px;
}
.subject-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.subject-chips button {
  max-width: 100%;
  overflow-wrap: anywhere;
  padding: 3px 8px;
  border: 0;
  border-radius: 4px;
  background: var(--primary-soft);
  color: var(--primary);
  font-size: 12px;
  cursor: pointer;
}
.subject-results {
  border: 1px solid var(--border);
  border-radius: 4px;
  background: var(--surface);
  overflow: hidden;
}
.subject-results p {
  padding: 10px;
  margin: 0;
  font-size: 13px;
}
.subject-options {
  max-height: 220px;
  overflow-y: auto;
}
.subject-option {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 38px;
  padding: 6px 10px;
  cursor: pointer;
  font-size: 13px;
}
.subject-option:has(input:disabled) {
  opacity: 0.45;
  cursor: not-allowed;
}
.subject-option:hover,
.subject-option.selected {
  background: var(--primary-soft);
}
.subject-option input {
  margin: 0;
  accent-color: var(--primary);
}
.subject-avatar {
  display: grid;
  place-items: center;
  flex: none;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  background: var(--surface-muted);
  color: var(--muted);
  font-size: 12px;
}
.subject-name {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.subject-results :deep(.pagination-bar) {
  margin: 0;
  padding: 8px;
}
</style>
